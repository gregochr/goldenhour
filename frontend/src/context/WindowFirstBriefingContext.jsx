import React, { createContext, useContext, useMemo } from 'react';
import { useBriefingNights, NIGHTS_LOADING } from '../hooks/useNights.js';
import PropTypes from 'prop-types';
import useBriefingFeeds, { EMPTY_ARRAY } from '../hooks/useBriefingFeeds.js';
import useHomeReach, { EMPTY_REACH } from '../hooks/useHomeReach.js';
import useRegionOrigin, { EMPTY_REGIONS } from '../hooks/useRegionOrigin.js';
import useRatingLens from '../hooks/useRatingLens.js';
import useReachLens from '../hooks/useReachLens.js';
import useReachVerdicts from '../hooks/useReachVerdicts.js';
import useHeatJoin, { EMPTY_GROUND_SETS, EMPTY_POINT_SETS } from '../hooks/useHeatJoin.js';
import useBaseLight from '../hooks/useBaseLight.js';
import useReaderAccess from '../hooks/useReaderAccess.js';
import useServedBriefing from '../hooks/useServedBriefing.js';
import useServedScores, { EMPTY_SCORES } from '../hooks/useServedScores.js';
import useUpcomingEvents from '../hooks/useUpcomingEvents.js';
import useWindowCards from '../hooks/useWindowCards.js';
import { ukDateStr, ukDateStrOffset } from '../utils/mapDates.js';
import { appNow } from '../utils/rewind.js';
import { SubRegionStatusProvider } from './SubRegionStatusContext.jsx';

/** A stable do-nothing setter, for a provider rendered without the reader's settings (tests). */
const NOOP = () => {};

const WindowFirstBriefingContext = createContext({
  briefing: null,
  allowedLocationIds: null,
  loading: false,
  heatStripCards: [],
  windowCards: [],
  paneItems: [],
  upcomingEvents: [],
  travelDayDates: new Set(),
  evaluationScores: EMPTY_SCORES,
  heatSpots: EMPTY_ARRAY,
  heatPointSets: EMPTY_POINT_SETS,
  heatUnratedSets: EMPTY_POINT_SETS,
  heatStoodSets: EMPTY_POINT_SETS,
  heatGroundSets: EMPTY_GROUND_SETS,
  reachById: EMPTY_REACH,
  reachSettled: false,
  scoresSettled: false,
  effectiveReachById: EMPTY_REACH,
  // Whether any drive is measured for the active origin (reach-scoped-card-plan D2). False without a provider.
  reachMeasured: false,
  origin: null,
  setOrigin: () => {},
  regions: EMPTY_REGIONS,
  todayStr: '',
  tomorrowStr: '',
  isPro: false,
  tideLocked: false,
  // Deliberately UNLOCKED: a provider-less render (every bare test) stays as it was (plan §3).
  scoresLocked: false,
  // Likewise UNLOCKED by default: a provider-less render keeps its picks (plan §3).
  picksLocked: false,
  // Likewise unlocked without a provider (plan §3).
  driveLocked: false,
  comingUpLastSeenDate: undefined,
  setComingUpLastSeenAt: () => {},
  nights: NIGHTS_LOADING,
  interests: null,
});

/**
 * The window-first subtree's single briefing fetch, and the derivations its rail needs.
 *
 * <h2>Why this arm owns its own fetch</h2>
 *
 * <p>Plan §4: this subtree owns its shell, its tab state and one {@code /api/briefing} fetch.
 * {@code AuroraStatusContext} is the shape this follows — with four differences it does not cover,
 * each of them load-bearing:
 *
 * <ul>
 *   <li><b>SWR hydrate.</b> The briefing is the page; a cold mount that waits on the network shows
 *       an empty rail for as long as the round-trip takes. Seeded from the cache, capped at 12h.</li>
 *   <li><b>The cache key is role-scoped, using the {@code briefing} namespace {@code swrCache.js}
 *       already reserves rather than a fresh one.</b> A new namespace would be a third
 *       multi-megabyte entry against iOS Safari's ~5MB ceiling, which {@code swrCache.js} already
 *       says briefing and forecasts do not both fit under.</li>
 *   <li><b>{@code cacheGeneration()} is captured BEFORE the await, never after.</b>
 *       {@code AuthContext.logout} awaits a network round-trip, clears the cache, and only then
 *       nulls the token; a revalidation resolving inside that window would otherwise re-plant the
 *       previous account's briefing under its role key. An unmount-cancel flag does not close it.</li>
 *   <li><b>A null response is ignored rather than stored.</b> {@code /api/briefing} answers 204
 *       when nothing is cached server-side; treating that as data would blank a good rail and
 *       poison the SWR entry.</li>
 * </ul>
 *
 * <p><b>Its two polled fetches apply their answers in the order they were asked for, not the
 * order they land.</b> A poll and a focus, or two focuses, can have two requests out at once, and
 * two requests finish in whatever order their server work does — the briefing is assembled at
 * serve time — so the older one can land second. Publishing whatever landed last put an older
 * briefing back on every card — and into the SWR cache, where the next cold start painted it
 * first — and older ratings back under the heat field. So each fetch numbers its requests and
 * drops an answer older than the one already applied (the refs in {@code useBriefingFeeds}). It composes with the last
 * two rules above rather than replacing either: the generation is still taken before the await,
 * and a null is still ignored — which also means a null moves nothing, so it cannot block an older
 * real briefing that lands after it.
 *
 * <h2>What it deliberately does not fetch</h2>
 *
 * <p>The briefing, the travel-day ranges, and the batch evaluation scores. Drive times stay behind
 * per-user reach (the reach contract, {@code GET /api/user/settings/reach}) is a separate,
 * never-cached fetch owned by whichever panel needs it — joining it into this payload would put
 * per-user data on an ETag-revalidated response, which is exactly what {@code HttpCachingConfig}
 * exists to prevent. The evaluation scores are the exception, and the reason is on {@code fetchScores} in {@code useBriefingFeeds}:
 * they are not read by anything the rail draws, but everything downstream of the map handoff this
 * arm now wires needs them. Per-user reach arrives at P8 through its own endpoint and must never
 * join this payload: {@code /api/briefing} is ETag-revalidated, which persists the body to a
 * browser HTTP cache JavaScript cannot evict on logout.
 *
 * <p>Travel days are not optional garnish: without them an away day rolls up as "All poor", which
 * says the forecast was bad when in fact none was run.
 *
 * @param {object} props
 * @param {React.ReactNode} props.children the v2 subtree
 * @param {number} [props.homeSettingsVersion] moved by {@code App}'s `useReaderSettings` when the
 *        home on record changes — a saved postcode, or a change the settings dialog's read finds
 *        — and at no other time. With {@code driveTimesVersion}, the reach fetch's only
 *        invalidation signal; see {@code useHomeReach}.
 * @param {number} [props.driveTimesVersion] moved by the same hook when the drive-time stamp on
 *        record changes — a recalculation, or a change the dialog's read finds.
 * @param {number} [props.subRegionsVersion] moved by {@code App} after a successful sub-region save
 *        (sub-regions-plan §5.4 S4): the briefing and the ratings are then fetched again, because the
 *        bodies on screen were shaped by the old picks. Starts at 0 and does nothing until it moves.
 * @param {Function} [props.onOpenSubRegions] opens Settings on the sub-region picker (sub-regions-plan §11 S5a-3):
 *        the Map's "Choose / Change / Add" buttons call it, and draw nothing without it.
 * @param {?{darkSkyNights: boolean}} [props.interests] what the reader shoots, for This week's dark-sky card
 * @param {(?string|undefined)} [props.homePlace] the home's place name, or its postcode, for the
 *        tick line; null when none is saved, undefined while that is not known. From
 *        `useReaderSettings`, the one record of the reader's settings — the map reads the same.
 * @param {(?string|undefined)} [props.comingUpLastSeenDate] the Coming up badge's latch, from
 *        the same record; see the note on these props at the top of the provider body.
 * @param {Function} [props.setComingUpLastSeenAt] writes that latch — the bootstrap write's and
 *        `Mark seen`'s route back to the record.
 */
export function WindowFirstBriefingProvider({
  children, homeSettingsVersion, driveTimesVersion, subRegionsVersion = 0, homePlace, comingUpLastSeenDate,
  homeLight, homeLightPending = false, interests = null,
  setComingUpLastSeenAt = NOOP, locations = EMPTY_ARRAY, onOpenSubRegions = null,
}) {
  // Which reader this is, as booleans; the role goes no further.
  const {
    username, briefingCacheKey, isPro, driveLocked, tideLocked, scoresLocked, picksLocked,
  } = useReaderAccess();

  // In this order: the order of these hooks is the order of the page's requests
  // (`WindowFirstBriefingRequestOrder.test.jsx`).
  const {
    rawBriefing, loading, travelRanges, rawScoreRows, scoresLoaded, scoresSettled, briefingSettled,
  } = useBriefingFeeds(briefingCacheKey, subRegionsVersion);
  const [reachById, reachSettled] = useHomeReach(driveLocked, homeSettingsVersion, driveTimesVersion);
  const {
    regions, origin, setOrigin, effectiveReachById, reachMeasured,
  } = useRegionOrigin(reachById, locations);

  // `homePlace` and `comingUpLastSeenDate` arrive as props, from `App`'s one record of the reader's
  // settings (`useReaderSettings`); this provider used to read `GET /api/user/settings` for them
  // itself, beside a second read of the same endpoint for the map's home. Both keep three states,
  // not two: `undefined` is "not known", and it renders NOTHING. Collapsing it onto null would tell
  // a user who has a home postcode that they have not set one, on nothing more than a dropped
  // request — plan §2.5 forbids a second source of truth for exactly this reason, and a wrong
  // answer is worse than silence. For the Coming up badge's latch (plan D3/P5) — the Europe/London
  // civil date the caller last opened that tab, ISO `YYYY-MM-DD`, or null once settled with no date
  // on record — `undefined` must render as no badge and no bootstrap write rather than a false
  // "never seen": a dropped settings request must not fire the once-only bootstrap PUT a second
  // time.

  // UK calendar, not the browser's — every date on the wire is keyed to the backend's
  // `ForecastHorizon.today`. `ukDateStrOffset` steps the UK date STRING; the local copy this
  // replaced stepped the browser's calendar and only then formatted in London, so its offset was a
  // hybrid of two calendars that collapsed onto today across an autumn DST boundary. One clock read
  // serves both, so a render that straddles midnight cannot put tomorrow two days ahead.
  const now = appNow();
  const todayStr = ukDateStr(now);
  const tomorrowStr = ukDateStrOffset(1, now);

  // The lens lives here rather than in the shell because the cards are built here: the gate has to
  // run inside the same memo that derives them, or the shell would filter a list the provider had
  // already counted. The role is not handed to it, so P7's rule that no `role` reaches the card
  // subtree is untouched: what the cards receive is a threshold.
  const reachLens = useReachLens(todayStr, driveLocked);
  // The bar's second axis, and it lives beside the first for the same reason: the cards are built
  // here, so both gates have to run inside the memo that derives them or the shell would filter a
  // list the provider had already counted. It takes no role — the floor is not a PRO control (see
  // the hook), so nothing new crosses plan §5c's line.
  const ratingLens = useRatingLens();

  const { briefing, allowedIdSet, allowedLocationIds } = useServedBriefing(rawBriefing, scoresLocked);
  const { upcomingEvents, travelDayDates } = useUpcomingEvents(briefing, travelRanges);

  /**
   * The Plan headline recomputed for each drive tier, from the server (reach-scoped-card-plan R2): while a matching
   * answer is held, the cards' verdict word, mean, confidence, thin count and pick are the active tier's, with the
   * scope said beside them. Asked for only when it can be true: a Pro or Admin reader, not drive-locked, not a
   * body shaped by sub-region picks, and with drives measured for the active origin (D2). Fetched once per
   * (briefing version, origin); a tier tap is a lookup in what is held and never a request. Null until then, and
   * the cards wear today's served word without scope words.
   */
  const reachVerdicts = useReachVerdicts({
    enabled: isPro && !driveLocked && allowedIdSet === null && reachMeasured,
    briefingVersion: briefing?.briefingVersion ?? null,
    originId: origin?.id ?? null,
    homeSettingsVersion,
    driveTimesVersion,
    userId: username ?? null,
  });

  const { baseLight, awayLight } = useBaseLight(origin, homeLight, homeLightPending);

  const { windowCards, heatStripCards, paneItems } = useWindowCards({
    briefing, upcomingEvents, travelDayDates, todayStr, tomorrowStr,
    reach: { map: effectiveReachById, measured: reachMeasured, tier: reachLens.tier },
    frame: { origin, allowedIds: allowedIdSet, locations, baseLight },
    minRating: ratingLens.minRating,
    reachVerdicts,
    picksLocked,
  });

  const { scoreRows, evaluationScores } = useServedScores(rawScoreRows, scoresLocked);
  const {
    heatSpots, heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets,
  } = useHeatJoin(locations, scoreRows, upcomingEvents, allowedIdSet, scoresLoaded);

  // The served nights, shared with This week and the map. Last, so it is the last request on a mount.
  const nights = useBriefingNights(origin, briefing, {
    enabled: briefingSettled, homeSettingsVersion, driveTimesVersion,
  });

  const value = useMemo(
    () => ({
      briefing, loading, heatStripCards, windowCards, paneItems, upcomingEvents,
      travelDayDates, evaluationScores, scoresLoaded, scoreRows,
      heatSpots, heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets,
      reachById, reachSettled, scoresSettled, todayStr, tomorrowStr, reachLens, reachVerdicts,
      ratingLens, homePlace, isPro, tideLocked, scoresLocked, picksLocked, driveLocked,
      // The origin and its two inputs. `effectiveReachById` is published beside `reachById` rather
      // than in place of it, because the two answer different questions and one consumer still
      // wants the home one: the planning area and the beyond line are statements about HOME, and
      // framing them from an away base would make "beyond 3h from home" a claim about Keswick.
      origin, setOrigin, regions, effectiveReachById, reachMeasured,
      comingUpLastSeenDate, setComingUpLastSeenAt, allowedLocationIds, baseLight, awayLight, nights,
      interests,
    }),
    [briefing, loading, heatStripCards, windowCards, paneItems, upcomingEvents,
      travelDayDates, evaluationScores, scoresLoaded, scoreRows,
      heatSpots, heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets,
      reachById, reachSettled, scoresSettled, todayStr, tomorrowStr, reachLens, reachVerdicts,
      ratingLens, homePlace, isPro, tideLocked, scoresLocked, picksLocked, driveLocked,
      origin, setOrigin, regions, effectiveReachById, reachMeasured,
      comingUpLastSeenDate, setComingUpLastSeenAt, allowedLocationIds, baseLight, awayLight, nights, interests],
  );

  return (
    <WindowFirstBriefingContext.Provider value={value}>
      {/* The S4 status read the Map's change buttons and doors share (S5a-3). It reads only while the body is
          shaped, so a Pro, Admin or flag-off reader makes no request. */}
      <SubRegionStatusProvider
        enabled={allowedLocationIds != null}
        version={subRegionsVersion}
        onOpen={onOpenSubRegions}
      >
        {children}
      </SubRegionStatusProvider>
    </WindowFirstBriefingContext.Provider>
  );
}

WindowFirstBriefingProvider.propTypes = {
  children: PropTypes.node,
  homeSettingsVersion: PropTypes.number,
  driveTimesVersion: PropTypes.number,
  /** Home's light from {@code App}'s own read, and whether it is still outstanding. */
  homeLight: PropTypes.object,
  homeLightPending: PropTypes.bool,
  subRegionsVersion: PropTypes.number,
  /** Opens Settings on the sub-region picker (S5a-3); absent, the Map's change buttons draw nothing. */
  onOpenSubRegions: PropTypes.func,
  /** Three states: a name, null for no postcode, undefined for not known — see the note above. */
  homePlace: PropTypes.string,
  interests: PropTypes.shape({ darkSkyNights: PropTypes.bool }),
  comingUpLastSeenDate: PropTypes.string,
  /**
   * Sets the Coming-up last-seen date directly — no transform, unlike {@code setOrigin}. Two
   * callers: the bootstrap write's response (plan D3's null→set transition) and `Mark seen`'s
   * optimistic clear, both of which already hold the exact ISO date string to publish (the
   * reader's own `todayStr`, or the value the settings PUT just echoed back) — there is nothing
   * for the setter to derive.
   */
  setComingUpLastSeenAt: PropTypes.func,
  /**
   * The enabled roster — the ONLY payload carrying coordinates (plan §3), and the reason this
   * provider needs a prop at all. Optional: the arm renders without it, minus the heat field.
   */
  locations: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string,
    lat: PropTypes.number,
    lon: PropTypes.number,
    regionName: PropTypes.string,
    bortleClass: PropTypes.number,
  })),
};

/**
 * The window-first briefing, its loading flag, the heat strip's thumbnails, the pane's ordered
 * contents and the three lens axes.
 *
 * @returns {{briefing: ?object, loading: boolean, heatStripCards: Array, windowCards: Array,
 *           allowedLocationIds: ?Array<number>,
 *           paneItems: Array, upcomingEvents: Array,
 *           travelDayDates: Set, heatSpots: Array, heatPointSets: Map,
 *           reachById: Map,
 *           reachLens: object, reachVerdicts: ?Object<string, Array>, ratingLens: object, homePlace: ?string,
 *           todayStr: string,
 *           tomorrowStr: string, isPro: boolean, tideLocked: boolean, scoresLocked: boolean,
 *           picksLocked: boolean,
 *           driveLocked: boolean,
 *           comingUpLastSeenDate: (string|null|undefined), setComingUpLastSeenAt: function}}
 */
export function useWindowFirstBriefing() {
  return useContext(WindowFirstBriefingContext);
}
