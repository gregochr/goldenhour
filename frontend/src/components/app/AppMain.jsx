import React from 'react';
import PropTypes from 'prop-types';
import { OlderDayFailureProvider } from '../../context/OlderDayFailureContext.jsx';
import WindowFirstShell from '../WindowFirstShell.jsx';
import HealthStatusPill, { HealthStatusDot, HealthStatusMenuLine } from '../HealthStatusPill.jsx';
import { AskProvider } from '../../context/AskContext.jsx';
import { buildMapPane, buildOperationsPane } from './appPanes.jsx';
import { consumeMapRoute } from '../../utils/mapRoute.js';

/**
 * Ask PhotoCast's provider, except while an admin's rewind is active.
 *
 * <p>No provider means {@code useAsk()} answers its default — Ask is off — so no entry, sheet or
 * request exists for the whole rewound page; see the call site for why that is the rule.
 *
 * @param {object} props
 * @param {boolean} props.rewound whether a rewind is active
 * @param {React.ReactNode} props.children
 */
function AskWhenLive({ rewound, children }) {
  return rewound ? children : <AskProvider>{children}</AskProvider>;
}

AskWhenLive.propTypes = {
  rewound: PropTypes.bool.isRequired,
  children: PropTypes.node,
};

/**
 * {@code <main>} (shell-app-split-plan.md, step A10): Ask PhotoCast's provider around the window-first shell, with
 * the shell's props drawn from the grouped hook results. It holds no state and calls no hook.
 *
 * <p>It renders under {@code PlanErrorBoundary}, so the shell's prop expressions and the two pane builders are
 * evaluated there: a throw in one shows the boundary's fallback.
 *
 * @param {object} props the hook results App holds, grouped by the hook that returned them
 * @param {object} props.bridge what {@code useShellBridge} returned
 * @param {object} props.settings what {@code useSettingsDialog} returned
 * @param {object} props.reader what {@code useReaderSettings} returned
 * @param {object} props.forecasts what {@code useForecasts} returned
 * @param {object} props.dateDomain what {@code useMapDateDomain} returned
 * @param {object} props.handoffs what {@code useMapHandoffs} returned
 * @param {object} props.bannerDoors what {@code useBannerDoors} returned
 * @param {object} props.lifted the evaluation scores and seasonal features the shell lifts, with their two setters
 * @param {object} props.session {@code isAdmin}, {@code role}, {@code isDown}, {@code logout} and {@code rewind}
 * @param {?object} props.todaysLight today's light at the reader's home
 * @param {?object} props.loadMapRoute the map view the page's address named at load
 * @returns {React.ReactElement} the page's main landmark
 */
export default function AppMain({
  bridge, settings, reader, forecasts, dateDomain, handoffs, bannerDoors, lifted, session, todaysLight, loadMapRoute,
}) {
  const { setActiveScreen, registerCloseDialogs, registerOpenMap } = bridge;
  const { settingsOpen, openSettings, openPostcodeSettings, openHomeSettings } = settings;
  const { homeCoords, placesHintDue, dismissPlacesHint, settlePlacesHint, settingsPending } = reader;
  const { loading: forecastsLoading, error: forecastsError } = forecasts;
  const { visibleLocations, allDates, hasForecastData, mapOffered } = dateDomain;
  const { mapTabHandoff, setMapFindOpen, openMapTabFromPlan, openFindOnMap } = handoffs;
  const { operations } = bannerDoors;
  const { isAdmin, isDown, logout, rewind } = session;
  const { briefingScores, seasonalFeatures, handleEvaluationScoresChange, handleSeasonalFeaturesChange } = lifted;
  return (
    <main className="px-4 pt-0 pb-6 not-phone:pt-6">
      {/* isDown is passed DOWN rather than applied here: the shell's masthead carries the cog
          and Sign out, and greying the whole subtree would strand a user with no route out of a
          broken app. */}
      {/* Ask PhotoCast's conversation (plan §2.6). Inside the briefing provider (it reads the
          briefing and the HOME reach map from it) and around the shell, so every Ask surface
          the shell draws — and, from F3, the map pane it hands over — sees one conversation.
          ⚠️ NOT MOUNTED UNDER A REWIND: the provider's first act is `GET /api/user/settings/ask`,
          and the axios interceptor stamps the rewound clock on every GET outside `/api/admin/`,
          while a POST sees the real clock (plan §1 #21). Without a provider `useAsk()` is Ask
          "off" and no Ask surface exists. `RewindGate` remounts this whole tree on every change,
          so the choice never has to flip in place. */}
      {/* Round the shell, so the map pane it is handed can say which older day failed to load. */}
      <OlderDayFailureProvider date={forecasts.olderDayFailure} onClear={forecasts.clearOlderDayFailure}>
        <AskWhenLive rewound={Boolean(rewind)}>
          <WindowFirstShell
            placesHintDue={placesHintDue}
            settingsPending={settingsPending}
            placesPending={forecastsLoading}
            onDismissPlacesHint={dismissPlacesHint}
            onSettlePlacesHint={settlePlacesHint}
            onScreenChange={setActiveScreen}
            registerOpenMap={registerOpenMap}
            loadMapRoute={loadMapRoute}
            onLoadMapRouteHandled={consumeMapRoute}
            onOpenSettings={openSettings}
            settingsOpen={settingsOpen}
            onSignOut={logout}
            // The dates the reader holds a colour forecast for — the Coming up tab withholds a
            // map door whose date is not among them (a 90-day feed, a few forecast days).
            // ⚠️ Three-valued: `null` means "not known yet" and leaves the doors as they were —
            // while the first fetch is outstanding, or when it failed with nothing on screen (a
            // failed request is not knowledge of an absence); only a settled list can withhold
            // one, and locations left by a cache hydrate or an earlier fetch keep theirs real.
            forecastDates={
              forecastsLoading || (forecastsError && visibleLocations.length === 0) ? null : allDates
            }
            light={todaysLight}
            // The Map pane's own home marker source, reused so the Plan surfaces' home marker and
            // reach rings can never name a different point (field-geography plan §2.1).
            homeCoords={homeCoords}
            // The band's nudge lands on the postcode field and hands over a way to find its own
            // successor for the dialog's close (see `useSettingsDialog`).
            onSetPostcode={openPostcodeSettings}
            contentDisabled={isDown}
            // The map doors (D2) — withheld under the identical rule that withholds `mapPane`
            // and `onOpenFullMap` below: a door onto no map is what §6 of the matrix plan bans.
            // No door UI ships in this phase (D3/D4 add the buttons), but the shell's own
            // `openMapTab` reads this prop already, so the wiring is live from here on.
            onOpenMapTab={hasForecastData ? openMapTabFromPlan : undefined}
            registerCloseDialogs={registerCloseDialogs}
            // The same admin gate the Operations pane uses, and for the same reason: the role
            // never crosses into the shell, which renders whatever node it is handed. Withheld for a
            // pilot user, who has no use for a build id or a WorldTides latency. The pill is
            // fed by `HealthStatusProvider`.
            healthPill={isAdmin ? (
              <HealthStatusPill />
            ) : null}
            // The phone masthead's two admin-only readings of the same health data (compact-chrome
            // plan R1): the 8px dot beside ⋯, and the ⋯ menu's status line that opens the panel the
            // dot owns. Same gate, same reason — nothing role-shaped crosses into the shell.
            healthDot={isAdmin ? <HealthStatusDot /> : null}
            healthStatusLine={isAdmin ? <HealthStatusMenuLine /> : null}
            onEvaluationScoresChange={handleEvaluationScoresChange}
            onSeasonalFeaturesChange={handleSeasonalFeaturesChange}
            locations={visibleLocations}
            mapHandoff={mapTabHandoff}
            // Find's Map picks (a place or a region), and Find's open state for the Map's menus. Withheld
            // with the Map door, under the same rule: a pick onto no map is a control that does nothing.
            onFindOnMap={mapOffered ? openFindOnMap : undefined}
            onFindOpenChange={setMapFindOpen}
            // Withheld when there is nothing to map, which is the same rule the Operations tab
            // follows and §6's ban on controls that open nothing. `hasForecastData` is false
            // whenever `GET /api/forecast` returned no rows for a visible location, and a Map tab
            // onto no data would be a tab onto a blank. (`allDates` can be empty while this is
            // true — a hides-only forecast — and then the pane draws chips and no window.)
            mapPane={mapOffered ? buildMapPane({
              dateDomain, handoffs, forecasts, reader, briefingScores, seasonalFeatures, onOpenSettings: openHomeSettings,
            }) : null}
            // The admin gate, in full. The shell takes no role, no `isAdmin` boolean and no prop shaped like one: it
            // draws the ☰ menu's Operations row and the view only for a pane it was handed, so withholding the pane
            // (and the opener) withholds both. The gate is applied here, on the `isAdmin` boolean, and nothing
            // role-derived crosses into the shell (plan §5c).
            operationsPane={isAdmin ? buildOperationsPane({ forecasts }) : null}
            operationsOpen={operations.isOpen}
            onOpenOperations={isAdmin ? () => operations.open() : undefined}
            onCloseOperations={operations.close}
          />
        </AskWhenLive>
      </OlderDayFailureProvider>
    </main>
  );
}

AppMain.propTypes = {
  bridge: PropTypes.shape({
    setActiveScreen: PropTypes.func.isRequired,
    registerCloseDialogs: PropTypes.func.isRequired,
    registerOpenMap: PropTypes.func.isRequired,
  }).isRequired,
  settings: PropTypes.shape({
    settingsOpen: PropTypes.bool.isRequired,
    openSettings: PropTypes.func.isRequired,
    openPostcodeSettings: PropTypes.func.isRequired,
    openHomeSettings: PropTypes.func.isRequired,
  }).isRequired,
  reader: PropTypes.shape({
    homeCoords: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
    placesHintDue: PropTypes.bool.isRequired,
    settingsPending: PropTypes.bool,
    dismissPlacesHint: PropTypes.func.isRequired,
    settlePlacesHint: PropTypes.func.isRequired,
  }).isRequired,
  forecasts: PropTypes.shape({
    loading: PropTypes.bool.isRequired,
    error: PropTypes.string,
    olderDayFailure: PropTypes.string,
    clearOlderDayFailure: PropTypes.func,
  }).isRequired,
  dateDomain: PropTypes.shape({
    visibleLocations: PropTypes.array.isRequired,
    allDates: PropTypes.arrayOf(PropTypes.string).isRequired,
    hasForecastData: PropTypes.bool.isRequired,
    mapOffered: PropTypes.bool.isRequired,
  }).isRequired,
  handoffs: PropTypes.shape({
    mapTabHandoff: PropTypes.object,
    setMapFindOpen: PropTypes.func.isRequired,
    openMapTabFromPlan: PropTypes.func.isRequired,
    openFindOnMap: PropTypes.func.isRequired,
  }).isRequired,
  bannerDoors: PropTypes.shape({
    operations: PropTypes.shape({
      isOpen: PropTypes.bool.isRequired,
      open: PropTypes.func.isRequired,
      close: PropTypes.func.isRequired,
    }).isRequired,
  }).isRequired,
  lifted: PropTypes.shape({
    briefingScores: PropTypes.instanceOf(Map).isRequired,
    seasonalFeatures: PropTypes.array.isRequired,
    handleEvaluationScoresChange: PropTypes.func.isRequired,
    handleSeasonalFeaturesChange: PropTypes.func.isRequired,
  }).isRequired,
  session: PropTypes.shape({
    isAdmin: PropTypes.bool.isRequired,
    isDown: PropTypes.bool.isRequired,
    logout: PropTypes.func.isRequired,
    rewind: PropTypes.shape({ to: PropTypes.string.isRequired }),
  }).isRequired,
  todaysLight: PropTypes.object,
  loadMapRoute: PropTypes.shape({
    date: PropTypes.string,
    eventType: PropTypes.string,
    locationId: PropTypes.number,
  }),
};
