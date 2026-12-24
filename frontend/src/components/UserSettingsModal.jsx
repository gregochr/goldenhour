import {
  useState, useEffect, useCallback, useRef,
} from 'react';
import PropTypes from 'prop-types';
import Modal from './shared/Modal';
import useBackLayer from '../hooks/useBackLayer.js';
import SubRegionSettingsSection from './subregions/SubRegionSettingsSection.jsx';
import {
  getSettings,
} from '../api/settingsApi';
import { useIsMobile } from '../hooks/useIsMobile.js';
import useHomeWrites from '../hooks/useHomeWrites.js';
import { useGuide } from '../context/GuideContext.jsx';
import DangerZoneSection from './settings/DangerZoneSection.jsx';
import DriveTimesSection from './settings/DriveTimesSection.jsx';
import EmailsSection from './settings/EmailsSection.jsx';
import HomeLocationSection from './settings/HomeLocationSection.jsx';
import LocalRadiusControl from './settings/LocalRadiusControl.jsx';
import ProfileSection from './settings/ProfileSection.jsx';
import SettingsHeader from './settings/SettingsHeader.jsx';
import { RefreshResult, RefreshSpinner } from './settings/RefreshViews.jsx';
import useAccountDeletion from '../hooks/useAccountDeletion.js';
import useDriveTimeRefresh from '../hooks/useDriveTimeRefresh.js';
import useFocusLanding from '../hooks/useFocusLanding.js';
import useHomeLocation from '../hooks/useHomeLocation.js';
import useLocalRadius, { DEFAULT_RADIUS_MILES } from '../hooks/useLocalRadius.js';
import useMinuteClock from '../hooks/useMinuteClock.js';
import useMarketingConsent, { useMarketingRefocus } from '../hooks/useMarketingConsent.js';
import AppearanceSetting from './AppearanceSetting.jsx';

/**
 * Settings modal — user profile, home postcode, and drive time management.
 */
export default function UserSettingsModal({
  onClose, onDriveTimesRefreshed, startSettingsRead, onHomeSaved, onDriveTimesRecalculated,
  focusField = null, restoreFocusFallback = null,
  onSignOut = undefined, onSubRegionsSaved = undefined,
}) {
  const [settings, setSettings] = useState(null);
  // True while a sub-region dialog (the phone picker sheet, or the save confirmation) is over this one:
  // `Modal`'s `stacked` then makes this layer inert so only one dialog is ever THE modal.
  const [subRegionsStacked, setSubRegionsStacked] = useState(false);
  // The guide as a dialog over this one (G2): the same stacked protocol as the sub-region layer.
  const { openGuide, guideModal } = useGuide();
  const stacked = subRegionsStacked || guideModal;
  const isMobile = useIsMobile();
  // The read on opening starts through the newest callback without the read re-running when the
  // callback's identity changes — it is made once, from a mount effect.
  const startSettingsReadRef = useRef(startSettingsRead);
  useEffect(() => { startSettingsReadRef.current = startSettingsRead; }, [startSettingsRead]);
  const [loading, setLoading] = useState(true);
  const homeWrites = useHomeWrites(DEFAULT_RADIUS_MILES);
  // Marketing-email consent. Seeded ONLY from the settings read below, never from `AuthContext`.
  const {
    marketingOptIn, setMarketingOptIn, marketingSaving, marketingSaved, marketingError, marketingErrorId,
    marketingBoxRef, marketingRefocusRef, marketingSavingRef, handleMarketingChange,
  } = useMarketingConsent();
  // Where focus goes when a step of this dialog removes the control the reader pressed.
  const { viewRef, setFocusRequest } = useFocusLanding();
  // Deleting the account. Its state lives here, above the views that replace the body.
  const deletion = useAccountDeletion({ setFocusRequest, onSignOut });
  const { deleting } = deletion;
  // Drive times. Above the radius and the home save, which both forget which home the times are for.
  const drive = useDriveTimeRefresh({
    setFocusRequest, settings, setSettings, onDriveTimesRefreshed, onDriveTimesRecalculated,
  });
  const {
    refreshing, refreshResult, setDriveTimesPostcode, refreshStatusRef, refreshDismissRef,
    refreshResultId, dismissRefreshResult,
  } = drive;
  // The local radius. It reads and writes the served settings, and its save can find the drive times gone.
  const {
    radius, setRadius, radiusSaving, radiusError, setRadiusError, handleRadiusCommit,
  } = useLocalRadius({
    settings, setSettings, homeWrites, setDriveTimesPostcode,
  });
  // The home postcode. After the radius and drive times, whose state a home save writes.
  const home = useHomeLocation({
    homeWrites, setSettings, setRadiusError, setDriveTimesPostcode, setFocusRequest, onHomeSaved,
  });
  const { postcodeRef, setPostcode } = home;
  const fetchSettings = useCallback(async () => {
    // Numbered by the page as it is ASKED, so an answer that lands after a newer one — this
    // dialog closed before it answered, then reopened and saved in — is dropped there.
    const report = startSettingsReadRef.current?.();
    try {
      const data = await getSettings();
      setSettings(data);
      if (!marketingSavingRef.current) setMarketingOptIn(data.marketingEmailOptIn === true);
      if (data.homePostcode) setPostcode(data.homePostcode);
      setRadius(data.localRadiusMiles ?? DEFAULT_RADIUS_MILES);
      // The hook keeps what the SERVER holds apart from the slider's display fallback. Without that the first
      // postcode save wrote 22 into the column V136 deliberately leaves NULL, converting "never chosen" into
      // "chose 22" and overriding the server-side default for a user who never touched the slider.
      homeWrites.load(data);
      if (data.driveTimesCalculatedAt && data.homePostcode) {
        setDriveTimesPostcode(data.homePostcode);
      }
      // A fresh read of the server, and how a home or its drive times changed elsewhere reach the
      // page. Nothing in THIS opening of the dialog can be saved until it has landed — the form is
      // not drawn before — but a save from an earlier opening can be, which is why it is numbered.
      report?.(data);
    } catch {
      // Settings fetch failed — modal will show skeleton state
    } finally {
      setLoading(false);
    }
  }, [homeWrites, marketingSavingRef, setMarketingOptIn, setRadius, setDriveTimesPostcode, setPostcode]);

  // Land on the field the caller opened the dialog for. The map's "centre on home" control, with
  // no postcode saved, is a signpost — it exists to say where the missing setting is — so it must
  // put the cursor there rather than leave the reader to find it among four sections.
  useEffect(() => {
    if (loading || focusField !== 'postcode') return;
    postcodeRef.current?.focus();
    postcodeRef.current?.select();
  }, [loading, focusField, postcodeRef]);

  const now = useMinuteClock();

  useEffect(() => {
    (async () => {
      await fetchSettings();
    })();
  }, [fetchSettings]);

  useMarketingRefocus(marketingSaving, marketingRefocusRef, marketingBoxRef);

  /**
   * The × and the backdrop, refused while a delete is out: closing then would drop a 403, 409 or
   * 429 on the floor with nobody to read it, and the reader would not know whether the account
   * had gone. (A 204 signs out whether or not the dialog is open.)
   */
  const closeUnlessDeleting = () => {
    if (!deleting) onClose();
  };

  /**
   * The Back button. The spinner, the result view and the body are all ONE `Modal` instance, so this is ONE
   * registration that never unregisters between them: Back closes Settings from the body AND from the result
   * view (not just the result), and is absorbed (`block`) while the drive-time spinner is up or a delete is
   * in flight, read live through the layer's in-place update. Registered here rather than through `Modal`'s
   * `back` because each view hands `Modal` a different `onClose`.
   */
  useBackLayer({ open: true, onBack: onClose, mode: refreshing || deleting ? 'block' : 'close' });

  const hasHome = settings?.homePostcode != null;
  const isPro = settings?.role === 'ADMIN' || settings?.role === 'PRO_USER';

  // ⚠️ The three views below share ONE `Modal` (same type, same place in the tree — the dialog
  // root keeps its identity, which is right), so without a `key` on each view's first element React
  // reconciles one view's nodes INTO the next by position. Found by this component's own test: the
  // spinner's focused status `<p>` survived as the result's `<p>` — still focused, its `tabindex`
  // stripped. jsdom leaves focus there; the browsers do not (measured: removing `tabindex` from a
  // focused element sends focus to `<body>` at once in Chromium, within a few frames in WebKit and
  // Firefox), so the reader was on `<body>` again while the landing effect, having seen focus
  // still on the reused node, stood down. The keys make every view change a replacement, which is
  // what the landings assume.
  // The three views' first elements are different components, so React replaces them without the keys
  // too. The keys keep that true if one wrapper is ever shared between them.

  // Blocking spinner during drive time refresh. Its status line is the one thing in it that can
  // hold focus, and it is where the reader lands — see `useDriveTimeRefresh`.
  if (refreshing) {
    return (
      <Modal
        label="Calculating drive times"
        restoreFocusFallback={restoreFocusFallback}
        data-testid="settings-modal"
      >
        <RefreshSpinner key="refresh-spinner" viewRef={viewRef} statusRef={refreshStatusRef} />
      </Modal>
    );
  }

  // Success flash after refresh
  if (refreshResult) {
    return (
      <Modal
        label="Drive times updated"
        onClose={dismissRefreshResult}
        closeOnEscape
        restoreFocusFallback={restoreFocusFallback}
        data-testid="settings-modal"
      >
        <RefreshResult
          key="refresh-result"
          viewRef={viewRef}
          dismissRef={refreshDismissRef}
          resultId={refreshResultId}
          locationsUpdated={refreshResult.locationsUpdated}
          onDismiss={dismissRefreshResult}
        />
      </Modal>
    );
  }

  // The body is ALWAYS wrapped in the same div: a phone rotated to landscape crosses 639px, and
  // swapping a Fragment for a div at that moment would remount everything inside (the sub-region
  // section would refetch, lose its draft and reopen its picker). On a phone the div is the scroller;
  // elsewhere `contents` removes its box, so the layout is the one it always was.
  const body = (
    <>
      {/* Appearance is the device's own choice: no request, so it sits OUTSIDE the settings fetch's loading and
          failed branches and works when the fetch fails (Fell F4b). */}
      <AppearanceSetting />
      {loading ? (
        <p className="text-sm text-ink-3 py-4">Loading…</p>
      ) : settings ? (
        <div className="flex flex-col gap-5">
          {/* Profile */}
          <ProfileSection settings={settings} />

          {/* Home location — deliberately ungated.

              The postcode used to sit behind the same Pro gate as the drive times it feeds, on the
              reasoning that it exists FOR those drive times. It no longer does: the masthead's
              light rule is drawn from this postcode too, and its empty state nudges the reader
              here to set one. A nudge that lands on a control the reader cannot operate is a dead
              end, and it would leave the band permanently dim for exactly the accounts the nudge
              is written for. So the split moved one level down — light times free, drive times and
              the local radius Pro — and it is enforced on those two controls individually.

              Nothing was unlocked on the backend by this: `UserSettingsController` has only ever
              carried `@PreAuthorize("isAuthenticated()")`, so `PUT /home` was already open to any
              account. The gate was frontend-only. */}
          <HomeLocationSection settings={settings} hasHome={hasHome} isPro={isPro} home={home}>
            <LocalRadiusControl
              isPro={isPro}
              hasHome={Boolean(settings?.homePostcode)}
              radius={radius}
              saving={radiusSaving}
              failed={radiusError}
              setRadius={setRadius}
              onCommit={handleRadiusCommit}
              saveOnLeave={homeWrites.saveRadiusOnLeave}
            />
          </HomeLocationSection>

          {/* Your sub-regions — drawn only when the server says enforcement is on (it renders nothing
              otherwise, for every role), so with the flag off Settings is exactly what it was. */}
          <SubRegionSettingsSection
            userRole={settings.role}
            autoOpen={focusField === 'subRegions'}
            onStackedChange={setSubRegionsStacked}
            onSaved={onSubRegionsSaved}
          />

          {/* Drive Times */}
          <DriveTimesSection
            drive={drive}
            isPro={isPro}
            hasHome={hasHome}
            calculatedAt={settings.driveTimesCalculatedAt}
            now={now}
          />

          {/* Emails — every role. */}
          <EmailsSection
            boxRef={marketingBoxRef}
            checked={marketingOptIn}
            saving={marketingSaving}
            saved={marketingSaved}
            failed={marketingError}
            errorId={marketingErrorId}
            onChange={handleMarketingChange}
          />
          {!isPro && (
            <p className="text-center text-ink-2 text-ctl">
              Your postcode sets your light times. Pro accounts also get drive times from home.
            </p>
          )}

          <DangerZoneSection deletion={deletion} />
        </div>
      ) : (
        <p className="text-sm text-danger py-4">Failed to load settings.</p>
      )}
    </>
  );

  return (
    <Modal
      label="Settings"
      onClose={closeUnlessDeleting}
      // Escape does what the × does (a delete in flight still refuses, via `closeUnlessDeleting`).
      // It is withheld while the sub-region sheet or its save confirmation is over this dialog: that
      // layer's own Escape closes it first, and `Modal` requires a stacked layer to stand down or one
      // press would answer both. The desktop inline picker is not a dialog, so Escape closes Settings.
      closeOnEscape={!stacked}
      // The dialog is already four sections tall and the open danger zone adds a field, an error
      // line and two buttons: on a short or keyboard-shortened phone the centred panel would clip
      // at both ends with no way to scroll. `Modal`'s root is a definite-height flex box, so
      // `max-h-full` caps the panel and `overflow-y-auto` scrolls the rest. On a phone the panel does
      // not scroll: the body below does, so the header (and its ×) can never be scrolled off screen
      // by the sub-region picker's `scrollIntoView`.
      className={isMobile ? 'max-h-full' : 'max-h-full overflow-y-auto'}
      stacked={stacked}
      restoreFocusFallback={restoreFocusFallback}
      data-testid="settings-modal"
    >
      <SettingsHeader
        key="settings"
        viewRef={viewRef}
        isMobile={isMobile}
        openGuide={openGuide}
        onClose={closeUnlessDeleting}
      />

      <div
        className={isMobile ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain' : 'contents'}
        data-testid="settings-body"
      >
        {body}
      </div>
    </Modal>
  );
}

UserSettingsModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onDriveTimesRefreshed: PropTypes.func,
  /**
   * Called as the dialog's own read of `GET /api/user/settings` starts, once per opening; it
   * returns the function the read's answer is reported through when it lands. `App`'s
   * `useReaderSettings` numbers the read by when it was asked and drops its answer if a newer one
   * has been applied by then; otherwise a home, or its drive times, changed elsewhere — on another
   * device, by the nightly drive-time job, or by a save whose response was lost — reach the page
   * here, and only a real change moves anything.
   */
  startSettingsRead: PropTypes.func,
  /**
   * Called with the settings a successful postcode save leaves — its response, carrying the
   * lookup's place name the save itself does not resolve. Not on a close, a failed save, a radius
   * save (which nothing on the page reads). `useReaderSettings` compares it with
   * its record, so re-saving the same postcode moves nothing.
   */
  onHomeSaved: PropTypes.func,
  /** Called with a successful drive-time recalculation's new stamp, and at no other time. */
  onDriveTimesRecalculated: PropTypes.func,
  /**
   * Field to focus once settings load: `'postcode'`, or `'subRegions'` (scrolls to the sub-region section and opens
   * its picker once that has loaded), or null to open normally.
   */
  focusField: PropTypes.oneOf(['postcode', 'subRegions']),
  /**
   * Returns the element to hand focus to on close when the control that opened this dialog has
   * gone — `Modal`'s opt-in of the same name. `App` passes one only for the masthead nudge, whose
   * button a saved postcode can replace while this dialog is still open.
   */
  restoreFocusFallback: PropTypes.func,
  /**
   * Called when the reader's session is over — their account was deleted (204), or the credentials
   * it was signed in with changed under it (401). `App` passes `logout`. Awaited, but nothing here
   * waits on its result: the page drops this dialog when the session goes.
   */
  onSignOut: PropTypes.func,
  /** Called after a sub-region save lands, so the app refetches the briefing and forecasts (S4). */
  onSubRegionsSaved: PropTypes.func,
};
