import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { AuroraStatusProvider } from './context/AuroraStatusContext.jsx';
import { WarningsProvider } from './context/WarningsContext.jsx';
import { AuroraViewlineProvider } from './context/AuroraViewlineContext.jsx';
import { useForecasts } from './hooks/useForecasts.js';
import { HealthStatusProvider, useHealthIsDown } from './context/HealthStatusContext.jsx';
import useAfterFirstPaint from './hooks/useAfterFirstPaint.js';
import { useTodaysLightState } from './hooks/useTodaysLight.js';
import useReaderSettings from './hooks/useReaderSettings.js';
import { usePostcodePrompt } from './hooks/usePostcodePrompt.js';
import { useSettingsDialog } from './hooks/useSettingsDialog.js';
import { useMapDateDomain } from './hooks/useMapDateDomain.js';
import { useMapHandoffs } from './hooks/useMapHandoffs.js';
import { useBannerDoors } from './hooks/useBannerDoors.js';
import { useRewind } from './hooks/useRewind.js';
import { useAuthLinkTokens } from './hooks/useAuthLinkTokens.js';
import { useShellBridge } from './hooks/useShellBridge.js';
import { useSessionBannerOffset } from './hooks/useSessionBannerOffset.js';
import { setRewind } from './utils/rewind.js';
import { clearForecastDetailCache } from './api/forecastApi.js';
import AppFooter from './components/app/AppFooter.jsx';
import PlanErrorBoundary from './components/PlanErrorBoundary.jsx';
import AppScreen from './components/app/AppScreen.jsx';
import AppOverlays from './components/app/AppOverlays.jsx';
import { GuideProvider } from './context/GuideContext.jsx';
import { FavouritesProvider } from './context/FavouritesContext.jsx';
import { TripPlanProvider } from './context/TripPlanContext.jsx';
import ChunkErrorBoundary from './components/shared/ChunkErrorBoundary.jsx';
import { bootDialogHistory } from './utils/dialogHistory.js';
import { takeMapRoute } from './utils/mapRoute.js';
import asChunkLoad from './utils/chunkLoad.js';

// Sign-in and the other auth pages, as ONE route chunk (`components/auth/AuthPages.jsx` re-exports all
// five; five `lazy()` calls on one module fetch it once). A signed-in reader never loads it, except
// the forced password change. `PostcodeCapture` is NOT among them: `PostcodePromptOverlay` imports it
// statically for every signed-in reader.
const authPages = () => asChunkLoad(import('./components/auth/AuthPages.jsx'));
const LoginPage = lazy(() => authPages().then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => authPages().then((m) => ({ default: m.RegisterPage })));
const ChangePasswordPage = lazy(() => authPages().then((m) => ({ default: m.ChangePasswordPage })));
const ForgotPasswordPage = lazy(() => authPages().then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => authPages().then((m) => ({ default: m.ResetPasswordPage })));

/** Page-sized stand-in for an auth page while its chunk loads: same full-height box, no content. */
function AuthFallback() {
  return <div className="min-h-screen" data-testid="auth-fallback" />;
}

/**
 * Suspense boundary for a lazily loaded auth page.
 *
 * @param {object} props
 * @param {React.ReactNode} props.children the lazy page
 */
function AuthSuspense({ children }) {
  return (
    <ChunkErrorBoundary variant="page" label="the sign-in page">
      <Suspense fallback={<AuthFallback />}>{children}</Suspense>
    </ChunkErrorBoundary>
  );
}

AuthSuspense.propTypes = { children: PropTypes.node.isRequired };

/**
 * Auth gate — renders {@link LoginPage} when no token is present,
 * or the main app otherwise. This keeps hooks out of the unauthenticated path.
 *
 * <p>The emailed-link tokens (password reset, email verification, waitlist invitation) and the effects
 * that clear them once signed in live in {@code useAuthLinkTokens}; this component only routes on them.
 */
function AuthGate() {
  const { token, mustChangePassword, registrationPending } = useAuth();
  const [showRegister, setShowRegister] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  // A reset or invitation link opened in this tab goes to its own page, not the one the reader had chosen.
  const leaveChosenPage = useCallback(() => {
    setShowForgot(false);
    setShowRegister(false);
  }, []);
  const {
    resetToken, setResetToken, verifyToken, setVerifyToken, inviteToken, setInviteToken,
  } = useAuthLinkTokens(token, leaveChosenPage);

  if (resetToken) {
    return (
      <AuthSuspense>
        {/* Keyed by the token, so that a new link starts a clean form. */}
        <ResetPasswordPage
          key={resetToken}
          token={resetToken}
          // A submit still out for an earlier link must not clear the newer one.
          onDone={() => setResetToken((current) => (current === resetToken ? null : current))}
          onRequestNewLink={() => {
            setResetToken(null);
            setShowForgot(true);
          }}
        />
      </AuthSuspense>
    );
  }

  // Also ahead of the token test: "Request a new link" on a dead link must reach this page for a
  // reader who is signed in on this browser too. Its "Back to sign in" then lands them in the app.
  if (showForgot) {
    return <AuthSuspense><ForgotPasswordPage onBackToLogin={() => setShowForgot(false)} /></AuthSuspense>;
  }

  // `registrationPending` keeps registration on screen after `completeRegistration` has stored the
  // new session: the `HOME` and Welcome steps run with a token already in place, and without it the
  // gate would swap to the app the moment the token appeared (login-registration plan §2 #2). Both
  // tests need it — the first to enter this branch, the second to pick the SAME `<RegisterPage>`
  // element (same type, same position, no key) so React keeps its instance and its `step` state
  // when `verifyToken` has been cleared by the effect in `useAuthLinkTokens`.
  if (!token || registrationPending) {
    // If there's a verification token in the URL, show RegisterPage in verify mode
    if (verifyToken || registrationPending) {
      return (
        <AuthSuspense>
          <RegisterPage
            verifyToken={verifyToken}
            onBackToLogin={() => {
              window.history.replaceState({}, '', '/');
              setVerifyToken(null);
              setShowRegister(false);
            }}
          />
        </AuthSuspense>
      );
    }
    if (showRegister || inviteToken) {
      return (
        <AuthSuspense>
          {/* Keyed by the invitation, so that a new one starts from the first step. */}
          <RegisterPage
            key={inviteToken ?? 'register'}
            inviteToken={inviteToken}
            onBackToLogin={() => {
              setInviteToken(null);
              setShowRegister(false);
            }}
          />
        </AuthSuspense>
      );
    }
    return (
      <AuthSuspense>
        <LoginPage
          onRegister={() => setShowRegister(true)}
          onForgotPassword={() => setShowForgot(true)}
        />
      </AuthSuspense>
    );
  }
  if (mustChangePassword) {
    return <AuthSuspense><ChangePasswordPage /></AuthSuspense>;
  }
  return <RewindGate />;
}

/**
 * Remounts the whole authenticated app whenever an admin sets or clears a rewind
 * (`utils/rewind.js`), so every clock read that happens once at mount — the Map tab's default
 * event, the Plan provider's SWR hydrate, the shell's "a passed window never comes back" assumption
 * — is re-evaluated against the rewound clock rather than patched one site at a time. The cost is a
 * reload-shaped reset of the UI (tab, selection, open dialogs) at the moment of the rewind, which is
 * the one moment the admin expects one: they have just asked for a different page.
 */
function RewindGate() {
  const rewind = useRewind();
  // A rewind is an admin's, for this signed-in page alone: it ends when the authenticated tree does
  // (sign-out, session expiry). Cleared HERE, on unmount, rather than in `AuthContext`'s own
  // sign-out path, because a store write there lands before `setToken(null)` and re-keys this gate
  // while the token is already gone — one remount of the whole app with no Authorization header,
  // every mount fetch a 401, and a spurious session-expired event out of the refresh interceptor.
  useEffect(() => () => setRewind(null), []);
  // The lazily-fetched popup detail is keyed by row id and should be clock-free, but nothing pins
  // that; dropping it on every change is free and keeps a rewound row from outliving the rewind.
  useEffect(() => { clearForecastDetailCache(); }, [rewind?.to]);
  return (
    <AuroraStatusProvider key={rewind?.to ?? 'live'}>
      <AuroraViewlineProvider>
        <HealthStatusProvider>
          <WarningsProvider>
            <AppInner />
          </WarningsProvider>
        </HealthStatusProvider>
      </AuroraViewlineProvider>
    </AuroraStatusProvider>
  );
}

/**
 * Inner app component — only rendered when the user is authenticated.
 */
function AppInner() {
  const { isAdmin, role, logout, postcodePromptSuppressed, suppressPostcodePrompt } = useAuth();
  // The admin's rewind, if any. Read ONCE per mount for the two seeds below (`RewindGate` remounts
  // this component on every change, so a mount always sees the rewind it was mounted for) and
  // live for the pill.
  const rewind = useRewind();
  /**
   * The map view to open at load (one-screen-plan.md D4): the page's own `#map/...` address, read here once (after
   * `takeLinkToken` / `takeInviteToken` had their turn in `main.jsx`) and rewritten to the bare path. Every device opens
   * on This week (owner, 2026-11-23), so with no address nothing opens. Spent by the shell once it has acted on it, so a
   * rewind remount does not replay it. Read through the module's memo, so React's StrictMode double-invoked initialiser
   * sees the same answer.
   */
  const [loadMapRoute] = useState(() => takeMapRoute());
  const bridge = useShellBridge();
  const {
    activeScreen, setActiveScreen, mapViewOpen, closeShellDialogs, closeAllShellDialogs, mapViewDoors,
  } = bridge;
  const sessionSlotRef = useSessionBannerOffset(mapViewOpen);
  const forecasts = useForecasts();
  const { locations, refresh } = forecasts;
  // Defer the long-lived health-status SSE stream until after first paint so it doesn't compete with
  // the critical forecast/briefing fetches during boot.
  const streamsReady = useAfterFirstPaint();
  const settings = useSettingsDialog({ streamsReady, refresh });
  // Only the boolean: the health value itself (with its per-tick `checkedAt`) lives in the provider
  // and the pill, so a health tick does not re-render this component.
  const isDown = useHealthIsDown();

  /** Briefing evaluation scores lifted from the Plan shell, passed to MapView. */
  const [briefingScores, setBriefingScores] = useState(new Map());
  const handleEvaluationScoresChange = useCallback((scores) => setBriefingScores(scores), []);

  /** Seasonal features lifted from the Plan shell, passed to MapView. */
  const [seasonalFeatures, setSeasonalFeatures] = useState([]);
  const handleSeasonalFeaturesChange = useCallback((features) => setSeasonalFeatures(features), []);

  /**
   * The one record of the reader's own settings: the home — for the tick line (through the Plan
   * provider), the map's HOME marker, reach rings and ⌂ control, and the Plan tab's home dot — the
   * Coming up last-seen date and the phone tide mode.
   * Read once on mount and kept current by the settings dialog's own answers, never by a read of
   * its own. With it, the two counters the reads derived from the home key on: each moves only
   * when an answer changes what it counts — the home, or its drive times — so the reads keyed on
   * them can drop a request a newer move supersedes. A counter rather than the values themselves:
   * its readers depend on server-side state this component never sees. See the hook.
   */
  const reader = useReaderSettings();
  const { postcodePromptDue, homeSettingsVersion, startSettingsRead, homeSaved } = reader;
  const prompt = usePostcodePrompt({
    postcodePromptDue, postcodePromptSuppressed, suppressPostcodePrompt, rewind, homeSaved, startSettingsRead,
  });
  /**
   * Today's light at the reader's home, for the window-first masthead's light rule.
   *
   * <p>Resolved here rather than inside the shell so the shell stays a render layer. Keyed on the
   * home counter alone — a drive-time recalculation cannot change the light — so saving a postcode
   * lights the rule without a reload.
   */
  const { light: todaysLight, pending: todaysLightPending } = useTodaysLightState(homeSettingsVersion);

  const dateDomain = useMapDateDomain({ locations, rewind, role, streamsReady });
  const {
    selectDate, visibleLocations, todayStr, tomorrowStr, auroraNightStr,
    auroraNightNow,
  } = dateDomain;

  const handoffs = useMapHandoffs({ rewind, selectDate, visibleLocations, briefingScores, todayStr, tomorrowStr });
  const { openMapTabFromPlan } = handoffs;
  const bannerDoors = useBannerDoors({
    isAdmin, mapViewOpen, closeShellDialogs, mapViewDoors, auroraNightStr, auroraNightNow,
    openMapTabFromPlan,
  });
  const { operations } = bannerDoors;

  return (
    // `app-safe` carries the viewport's safe-area insets as padding, so everything in normal flow below is inset
    // without knowing about them (index.css's "Safe areas" block lists the elements that DO have to know, because they
    // touch a viewport edge themselves). One layout on every screen: the map is a fixed VIEW over the shell
    // (`MapScreen`, one-screen-plan.md D11), so the page no longer recasts itself as a viewport-height flex column
    // while the map is showing.
    // Your places: a boolean, never the role, so a Lite reader's provider never calls the endpoint.
    <FavouritesProvider pro={role === 'PRO_USER' || role === 'ADMIN'}>
    {/* The plans write to the bookmarks' toast, so they sit inside its provider. No request under a Rewind. */}
    <TripPlanProvider on={(role === 'PRO_USER' || role === 'ADMIN') && !rewind}>
    <GuideProvider closeShellDialogs={closeAllShellDialogs} activeScreen={activeScreen}>
    <div className="app-safe min-h-screen bg-bg">
      {/* The boundary and the briefing provider wrap BOTH the banner block and <main>, in that order
          (aurora-banner-plan.md §4 D1); `AppScreen` holds all of it. The aurora banner frames its field
          to the reader's planning area and breaks a tie by the HOME drive, and both live only in the
          briefing provider. Neither wrapper renders a DOM node (`PlanErrorBoundary` returns `children`
          when healthy, the provider is a bare context provider), so the banner block and <main> stay
          DIRECT children of the root flex column — `App.test.jsx` pins it. The provider is mounted
          INSIDE the boundary, not beside it, so a provider crash is caught the same way a shell crash is
          (§4.1) — the reader always lands on the same fallback rather than a blank page. The one
          behaviour change, stated: a crash now also removes the banner block (session expiry, the rewind
          pill, the run-complete and backend-down notices) behind the fallback, which carries its own Sign
          out and its own <main> (the boundary sits outside `AppMain`'s <main>, so the fallback supplies
          the landmark and the inset itself). */}
      <PlanErrorBoundary onSignOut={logout} onCrash={() => setActiveScreen('plan')}>
        <AppScreen
          bridge={bridge}
          settings={settings}
          reader={reader}
          forecasts={forecasts}
          dateDomain={dateDomain}
          handoffs={handoffs}
          bannerDoors={bannerDoors}
          lifted={{
            briefingScores, seasonalFeatures, handleEvaluationScoresChange, handleSeasonalFeaturesChange,
          }}
          session={{ isAdmin, role, isDown, logout, rewind }}
          sessionSlotRef={sessionSlotRef}
          todaysLight={todaysLight}
          todaysLightPending={todaysLightPending}
          loadMapRoute={loadMapRoute}
        />
      </PlanErrorBoundary>

      <AppFooter inert={mapViewOpen} hidden={operations.isOpen} />

      <AppOverlays
        settings={settings}
        reader={reader}
        prompt={prompt}
        role={role}
        rewind={rewind}
        onSignOut={logout}
        onDriveTimesRefreshed={refresh}
      />

    </div>
    </GuideProvider>
    </TripPlanProvider>
    </FavouritesProvider>
  );
}

/**
 * Root application component. Wraps the app in the authentication provider.
 */
export default function App() {
  // Strips a Back marker a previous page load left on this entry and heals `scrollRestoration`. Idempotent: the
  // first dialog registration boots the engine lazily as well, so this is only what makes a reload onto a
  // 'manual' entry heal before any dialog has opened (see `utils/dialogHistory.js`).
  useEffect(() => { bootDialogHistory(); }, []);
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
