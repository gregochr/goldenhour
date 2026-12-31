import React, { useEffect } from 'react';
import PropTypes from 'prop-types';
import SessionExpiryBanner from '../SessionExpiryBanner.jsx';
import AppBannerBlock from './AppBannerBlock.jsx';
import AppMain from './AppMain.jsx';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../../context/WindowFirstBriefingContext.jsx';

/**
 * Lifts the dates the briefing SERVES a window for out of the provider, to `AppInner`'s Map date
 * domain. Renders nothing. The server's rendered set is the authority; the client's T+3 cut exists
 * only to drop unserved filler days, so a date the briefing serves is never cut — which matters when
 * the device's UK date is behind the server's and the server's T+3 is the client's T+4. The key is the
 * sorted, comma-joined date list, so a poll that changes nothing does not re-render the app.
 *
 * @param {object} props
 * @param {(dates: string[]) => void} props.onChange receives the served dates, ascending
 */
function ServedDatesReporter({ onChange }) {
  const { upcomingEvents } = useWindowFirstBriefing();
  const key = [...new Set(upcomingEvents.map((e) => e.date))]
    // The `Set` has removed repeats, so two dates are never equal here.
    .sort((a, b) => {
      if (a < b) return -1;
      return 1;
    })
    .join(',');
  useEffect(() => {
    onChange(key ? key.split(',') : []);
  }, [key, onChange]);
  return null;
}

ServedDatesReporter.propTypes = {
  onChange: PropTypes.func.isRequired,
};

/**
 * Lifts the served night in progress to {@code App} (night-nav-plan.md "Client model (B0)"): the first served night
 * and the instant it ends, which is what keeps a LITE reader on it past midnight. It draws nothing.
 *
 * @param {object} props
 * @param {(night: ?object) => void} props.onChange
 */
function RunningNightReporter({ onChange }) {
  const { nights } = useWindowFirstBriefing();
  const date = nights?.data?.nights?.[0]?.date ?? null;
  const endsAt = nights?.data?.currentNightEndsAt ?? null;
  useEffect(() => {
    onChange(date ? { currentNightDate: date, currentNightEndsAt: endsAt } : null);
  }, [date, endsAt, onChange]);
  return null;
}

RunningNightReporter.propTypes = {
  onChange: PropTypes.func.isRequired,
};

/**
 * Everything under the Plan's error boundary (shell-app-split-plan.md, step A10): the briefing provider, the dates it
 * serves, the session notice's slot, the banner block and {@code <main>}. It holds no state and calls no hook, so
 * the boundary's fallback loses nothing with it, and it adds no DOM node.
 *
 * @param {object} props the banner slot's ref, and the hook results {@code AppMain} takes, all of which go on to it
 * @param {{current: ?Element}} props.sessionSlotRef the session notice's slot, measured by
 *        {@code useSessionBannerOffset}; a prop of its own, because a ref inside a group fails
 *        {@code react-hooks/refs}
 * @returns {React.ReactElement} the provider and what it wraps
 */
export default function AppScreen({ sessionSlotRef, todaysLightPending = false, ...groups }) {
  const {
    bridge, settings, reader, dateDomain, bannerDoors, session, todaysLight,
  } = groups;
  const { mapViewOpen } = bridge;
  const { subRegionsVersion, openSubRegionsSettings } = settings;
  const {
    homePlace, comingUpLastSeenDate, setComingUpLastSeenDate, homeSettingsVersion, driveTimesVersion, interests,
  } = reader;
  const { setServedDates, setServedNight, visibleLocations, mapOffered } = dateDomain;
  const { isAdmin, role, isDown, rewind } = session;
  return (
    /* `locations` joins `homeSettingsVersion` here because the heat field's catalogue is
       a join across two contracts and only ONE of them carries geography: the briefing
       and scores payloads have no lat/lng and are not to be given any (plan §3). The
       shell already received the same memoised array; the provider needs it to build the
       join once for the strip, the row maps and the Map tab rather than three times. */
    <WindowFirstBriefingProvider
      homeSettingsVersion={homeSettingsVersion}
      driveTimesVersion={driveTimesVersion}
      subRegionsVersion={subRegionsVersion}
      onOpenSubRegions={openSubRegionsSettings}
      homePlace={homePlace}
      interests={interests}
      comingUpLastSeenDate={comingUpLastSeenDate}
      setComingUpLastSeenAt={setComingUpLastSeenDate}
      locations={visibleLocations}
      homeLight={todaysLight}
      homeLightPending={todaysLightPending}
    >
      <ServedDatesReporter onChange={setServedDates} />
      <RunningNightReporter onChange={setServedNight} />
      <div>
        {/* With the map view open the session notice stays reachable: fixed over the view (z 49, between the view's 48
            and `Modal`'s 50), because a reader about to be signed out must be able to refresh the session. */}
        <div
          ref={sessionSlotRef}
          className={mapViewOpen ? 'fixed top-0 inset-x-0 z-[49]' : undefined}
          data-testid="session-banner-slot"
        >
          <SessionExpiryBanner />
        </div>
        <AppBannerBlock
          mapViewOpen={mapViewOpen}
          mapOffered={mapOffered}
          isAdmin={isAdmin}
          role={role}
          rewind={rewind}
          isDown={isDown}
          doors={bannerDoors}
        />
      </div>
      <AppMain {...groups} />
    </WindowFirstBriefingProvider>
  );
}

AppScreen.propTypes = {
  // Every group goes on to AppMain; the ones named again below carry what is read HERE.
  ...AppMain.propTypes,
  sessionSlotRef: PropTypes.shape({ current: PropTypes.instanceOf(Element) }).isRequired,
  todaysLightPending: PropTypes.bool,
  bridge: PropTypes.shape({ mapViewOpen: PropTypes.bool.isRequired }).isRequired,
  settings: PropTypes.shape({
    subRegionsVersion: PropTypes.number.isRequired,
    openSubRegionsSettings: PropTypes.func.isRequired,
  }).isRequired,
  reader: PropTypes.shape({
    homePlace: PropTypes.string,
    interests: PropTypes.shape({ darkSkyNights: PropTypes.bool }),
    comingUpLastSeenDate: PropTypes.string,
    setComingUpLastSeenDate: PropTypes.func.isRequired,
    homeSettingsVersion: PropTypes.number.isRequired,
    driveTimesVersion: PropTypes.number.isRequired,
  }).isRequired,
  dateDomain: PropTypes.shape({
    setServedDates: PropTypes.func.isRequired,
    visibleLocations: PropTypes.array.isRequired,
    mapOffered: PropTypes.bool.isRequired,
  }).isRequired,
  bannerDoors: PropTypes.shape({
    handleAuroraViewOnMap: PropTypes.func.isRequired,
    openOperations: PropTypes.func.isRequired,
  }).isRequired,
  session: PropTypes.shape({
    isAdmin: PropTypes.bool.isRequired,
    role: PropTypes.string,
    isDown: PropTypes.bool.isRequired,
    rewind: PropTypes.shape({ to: PropTypes.string.isRequired }),
  }).isRequired,
};
