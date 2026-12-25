import React, { createContext, useContext, useMemo } from 'react';
import PropTypes from 'prop-types';
import { useAuth } from '../context/AuthContext.jsx';
import useBriefingFeeds, { EMPTY_ARRAY } from '../hooks/useBriefingFeeds.js';
import useHomeReach, { EMPTY_REACH } from '../hooks/useHomeReach.js';
import useRegionOrigin, { EMPTY_REGIONS } from '../hooks/useRegionOrigin.js';
import useRatingLens from '../hooks/useRatingLens.js';
import useReachLens from '../hooks/useReachLens.js';
import useReachVerdicts from '../hooks/useReachVerdicts.js';
import { isTravelDate } from '../utils/conversions.js';
import { isEventPast } from '../utils/briefingDisplay.js';
import { buildWindowCards } from '../utils/windowFirstCards.js';
import { withBaseTimes } from '../utils/baseLight.js';
import { useTodaysLightState } from '../hooks/useTodaysLight.js';
import { buildHeatStripCards } from '../utils/windowFirstStrip.js';
import { buildPaneItems } from '../utils/windowFirstAway.js';
import {
  buildHeatPointSets, buildHeatSpots, buildHeatWindowStates, buildUnratedPointSets,
} from '../utils/heatSpots.js';
import { stoodPointSetsOf } from '../utils/mapStandDown.js';
import { AWAY_TIER_ID } from '../utils/planOrigin.js';
import { ukDateStr, ukDateStrOffset } from '../utils/mapDates.js';
import { lastPlanDateStr } from '../utils/comingUpHandoff.js';
import { buildGroundSets, isShaped } from '../utils/pickScope.js';
import { SubRegionStatusProvider } from './SubRegionStatusContext.jsx';

/** Shared empty map, so the context default and the pre-fetch state are identity-stable. */
const EMPTY_SCORES = new Map();

/**
 * The heat point sets' empty value, which is a MAP — the shape `buildHeatPointSets` returns and the
 * shape `WindowFirstHeatStrip`'s PropTypes require. It was `EMPTY_ARRAY`, which every consumer
 * survived only because they reach for it as `pointSets?.get?.(key)`; a consumer that iterated it,
 * or a PropTypes check on a provider-less render, would have found an array under a Map's name.
 */
const EMPTY_POINT_SETS = new Map();
const EMPTY_GROUND_SETS = new Map();

/** A stable do-nothing setter, for a provider rendered without the reader's settings (tests). */
const NOOP = () => {};

const SCORE_ROW_PRO_FIELDS = ['fierySkyPotential', 'goldenHourPotential', 'summary'];
const SLOT_PRO_FIELDS = ['fierySkyPotential', 'goldenHourPotential', 'claudeSummary', 'claudeHeadline'];

/** A copy of {@code obj} without the named keys. */
function without(obj, keys) {
  const copy = { ...obj };
  for (const k of keys) delete copy[k];
  return copy;
}

/**
 * The score rows a Lite reader is served: rating, verdict, triage and light times kept, the Red Sky /
 * Golden Hour potentials and the written why removed (pro-features-gate-plan.md §5.1).
 */
function stripScoreRows(rows) {
  return rows.map((row) => without(row, SCORE_ROW_PRO_FIELDS));
}

/** Slots without the Pro fields. */
function stripSlots(slots) {
  return slots.map((slot) => without(slot, SLOT_PRO_FIELDS));
}

/**
 * The briefing a Lite reader draws from: every slot loses the potentials and the per-location prose.
 * Region prose, ratings and verdicts are untouched. A null briefing stays null.
 */
function stripBriefingScores(briefing) {
  if (!briefing || !Array.isArray(briefing.days)) return briefing;
  return {
    ...briefing,
    days: briefing.days.map((day) => ({
      ...day,
      ...(Array.isArray(day.eventSummaries) && {
        eventSummaries: day.eventSummaries.map((ev) => ({
          ...ev,
          ...(Array.isArray(ev.regions) && {
            regions: ev.regions.map((region) => ({
              ...region,
              ...(Array.isArray(region.slots) && { slots: stripSlots(region.slots) }),
            })),
          }),
          ...(Array.isArray(ev.unregioned) && { unregioned: stripSlots(ev.unregioned) }),
        })),
      }),
    })),
  };
}

const TIDE_BADGE_TYPES = new Set(['SPRING_TIDE', 'KING_TIDE']);

/**
 * Removes, for a Lite reader, the structured fields that relate the tide to the light
 * (docs/engineering/tide-light-pro-plan.md F1): each window's {@code tide.nearestOffset} (and the
 * strip's {@code lightAlignment}, {@code nearestHeight} and {@code eventTime}), the
 * {@code detail} and {@code eventTime} of its spring/king window badges, and big seas'
 * {@code alignedEvent}/{@code gapMinutes}/{@code gapSide} and {@code structures[].aligned}. Only whole
 * fields go; no prose is edited. Defence in depth ahead of the server strip (B1), and it scrubs a
 * pre-B1 body still held in the Lite SWR entry.
 */
function stripTideLight(briefing) {
  if (!briefing) return briefing;
  const stripWindow = (win) => {
    if (!win) return win;
    return {
      ...win,
      ...(win.tide && { tide: { ...win.tide, nearestOffset: null, lightAlignment: null, nearestHeight: null, eventTime: null } }),
      ...(Array.isArray(win.badges) && {
        badges: win.badges.map((b) => (TIDE_BADGE_TYPES.has(b?.type)
          ? { ...b, detail: null, eventTime: null }
          : b)),
      }),
    };
  };
  return {
    ...briefing,
    ...(Array.isArray(briefing.days) && {
      days: briefing.days.map((day) => ({
        ...day,
        ...(Array.isArray(day.eventSummaries) && {
          eventSummaries: day.eventSummaries.map((ev) => (
            ev?.window ? { ...ev, window: stripWindow(ev.window) } : ev)),
        }),
      })),
    }),
    ...(Array.isArray(briefing.bigSeas) && {
      bigSeas: briefing.bigSeas.map((d) => ({
        ...d,
        alignedEvent: null,
        gapMinutes: null,
        gapSide: null,
        ...(Array.isArray(d.structures) && {
          structures: d.structures.map((st) => ({ ...st, aligned: false })),
        }),
      })),
    }),
  };
}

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
});

/**
 * The events this arm renders: the backend's own ordered, capped list, minus any that have
 * elapsed since the payload was built.
 *
 * <p><b>The list is the backend's answer and this function does not second-guess it.</b> Ordering
 * and the event cap left the client at Phase 3 (`PlanRenderLimits.MAX_VISIBLE_EVENTS`), because
 * the backend scopes the BEST/ALSO picks to exactly this set — and while the two were derived
 * independently a pick could name a window with no card. Re-applying a cap here would be a second
 * opinion about the same question, which is the defect, not the fix.
 *
 * <p><b>What remains is a data-freshness defence, not an aggregation.</b> An SWR-cached payload
 * paints from up to 12h old, over which an event named in it will have passed; the filter drops
 * those. It is deliberately the same `isEventPast` the rest of the app uses, so a stale-cache
 * decision cannot diverge from the rest of the client's idea of "past". Against a fresh payload it
 * is a no-op — the backend applied its own pastness, against a UTC instant, moments earlier.
 *
 * <p><b>The degrade is a walk of the days, uncapped.</b> `renderedEvents` is absent from a payload
 * cached before the field existed and from one served by an older backend mid-deploy; returning
 * nothing there would blank the pane. Uncapped on purpose — the cap is the backend's to own, and
 * restoring a client-side copy for the degrade would reintroduce exactly the constant this phase
 * deleted — but it IS bounded at the last Plan date (T+3, `lastPlanDateStr`), the one date filter the
 * client keeps. The next fetch fixes it within seconds. Absent and empty are different answers, and the
 * payload contract keeps them apart: empty means the projector ran and found no live window.
 *
 * @param {?object} briefing the briefing payload
 * @returns {Array} [{date, targetType}], in render order
 */
function selectUpcomingEvents(briefing) {
  const days = briefing?.days || [];
  const summaryFor = (date, targetType) => days
    .find((d) => d.date === date)?.eventSummaries
    ?.find((es) => es.targetType === targetType);
  // The degrade walk stops at the last day Plan renders (T+3), so a briefing that still carries T+4
  // cannot put a card the served path would never show on screen for the seconds before the refetch.
  const lastDate = lastPlanDateStr(ukDateStr());
  const listed = briefing?.renderedEvents
    ?? days.filter((d) => d.date <= lastDate).flatMap((d) => (d.eventSummaries || [])
      .map((es) => ({ date: d.date, targetType: es.targetType })));

  return listed.filter(({ date, targetType }) => {
    const es = summaryFor(date, targetType);
    // A named event with no summary is a payload that contradicts itself. Drop it rather than let
    // a card, a tile or a pick be built from `undefined` further down.
    // `date` is passed because a day whose slots the coverage filter withdrew carries no time
    // inside its regions, and the date is then the only evidence the event has happened.
    return es != null && !isEventPast(es, date);
  });
}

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
  homeLight, homeLightPending = false,
  setComingUpLastSeenAt = NOOP, locations = EMPTY_ARRAY, onOpenSubRegions = null,
}) {
  const { role, username } = useAuth();
  const briefingCacheKey = `briefing:${role || 'anon'}`;
  // Drive times from home are Pro (docs/engineering/pro-features-gate-plan.md §9). Declared up here
  // because the reach fetch below needs it. `isPro` is declared here once, for every lock below.
  const isPro = role === 'PRO_USER' || role === 'ADMIN';
  const driveLocked = !isPro;

  // In this order: the order of these hooks is the order of the page's requests
  // (`WindowFirstBriefingRequestOrder.test.jsx`).
  const {
    rawBriefing, loading, travelRanges, rawScoreRows, scoresLoaded,
  } = useBriefingFeeds(briefingCacheKey, subRegionsVersion);
  const reachById = useHomeReach(driveLocked, homeSettingsVersion, driveTimesVersion);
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
  /**
   * Batch-scored ratings, keyed `regionName|date|targetType|locationName`.
   *
   * <p><b>Not for this arm's own rendering — for the map it hands off to.</b> P4c wires
   * `onShowOnMap` into the v2 arm for the first time, and everything downstream of that handoff
   * reads these scores: `MapView` decides which pins are even *visible* from the rating (`resolveStandDown`
   * treats a location with no rating and a triage row as stood down, and `forecast_evaluation` is
   * in practice a triage table — three quarters of its rows carry a null rating). Without them a
   * user clicking a tile that says "Worth it" gets an overlay with no prose over a map with almost
   * no pins.
   *
   * <p>So this is the one thing the "we only fetch the briefing and the travel days" rule gives up,
   * and it gives it up because this same change created the need. The key format is load-bearing:
   * `buildBriefingScoreIndex` splits on the last three `|` fields.
   *
   * <p><b>The raw rows are kept as well, and the two shapes are not redundant.</b> The map above is
   * keyed by location NAME and drops every row whose region or name is missing — fine for the map
   * handoff, which looks a marker up by the name it is drawing. The heat join cannot use it: a name
   * is a display string an admin can edit, so the join is `locationId`-first with the name only as
   * a fallback (`heatSpots.js`), and the id is exactly what this key format discards. Keeping the
   * response rather than adding a second id-keyed index means one contract, one fetch, and no
   * chance of the two indexes disagreeing about which rows the response contained.
   */


  // UK calendar, not the browser's — every date on the wire is keyed to the backend's
  // `ForecastHorizon.today`. `ukDateStrOffset` steps the UK date STRING; the local copy this
  // replaced stepped the browser's calendar and only then formatted in London, so its offset was a
  // hybrid of two calendars that collapsed onto today across an autumn DST boundary.
  const todayStr = ukDateStr();
  const tomorrowStr = ukDateStrOffset(1);

  // The lens lives here rather than in the shell because the cards are built here: the gate has to
  // run inside the same memo that derives them, or the shell would filter a list the provider had
  // already counted. `role` is already in this component for the SWR cache key, so gating costs no
  // new dependency — and P7's rule that no `role` reaches the card subtree is untouched, because
  // what the cards receive is a threshold, not a role.
  // The origin supplies the DEFAULT tier rather than selecting one — see `useReachLens` for the two
  // review findings that rules out (a localStorage write that outlives the in-memory origin, and a
  // far mark measuring against a number the bar's own reset button contradicts).
  const reachLens = useReachLens(
    todayStr, driveLocked, origin ? AWAY_TIER_ID : null,
  );
  const defaultLimitMinutes = reachLens.defaultTier.limitMinutes;
  // The bar's second axis, and it lives beside the first for the same reason: the cards are built
  // here, so both gates have to run inside the memo that derives them or the shell would filter a
  // list the provider had already counted. It takes no role — the floor is not a PRO control (see
  // the hook), so nothing new crosses plan §5c's line.
  const ratingLens = useRatingLens();

  // A boolean, never the role. Plan §5c: `role` enters this arm at the provider and stops there, and
  // what anything below receives is a decision already made — a threshold for the lens, a boolean
  // for a gate. `isLiteUser` lived here too until the
  // Coming up redesign's P6 deleted its only reader (the Plan doors' `HotTopicStrip` panel,
  // `docs/engineering/coming-up-plan.md` D7) — removed rather than left as a readerless field,
  // the same orphan-hunting discipline that phase applied to `auroraTonight`/`HotTopic.tideRun`.
  // The Map's tide curve and per-location tide match are Pro (docs/engineering/tide-pro-gate-plan.md §3).
  // Same derivation as the drive filter: the role stops here, a boolean goes down.
  const tideLocked = !isPro;
  // Red Sky / Golden Hour scores and the per-location written why are Pro (docs/engineering/
  // pro-features-gate-plan.md §3, §5). Same shape as the tide lock: a boolean goes down, the role stops here.
  const scoresLocked = !isPro;
  // Best bets (`window.pick`) are Pro (plan §3, §7). Same shape: a boolean goes down, the role stops here.
  const picksLocked = !isPro;

  // The briefing the page is drawn from. Unlocked it is THE fetched object (identity kept, so every PRO
  // memo chain below runs exactly as before); locked it is a copy whose slots lack the scores and the
  // written why. Region prose is untouched. `rawBriefing` is only ever read here and by the SWR write.
  const briefing = useMemo(
    () => (scoresLocked ? stripTideLight(stripBriefingScores(rawBriefing)) : rawBriefing),
    [rawBriefing, scoresLocked],
  );

  // Keyed on the briefing OBJECT, not on generatedAt. Keying on the timestamp looks like the
  // cheaper choice — a poll returning a byte-identical payload still hands back a fresh object —
  // but generatedAt is the BUILD time, and this payload is re-derived at SERVE time: the window
  // projection, the picks and each region's confidence are all computed per request. So two
  // responses can carry the same generatedAt and different content, and the memo would hold the
  // stale one. What it bought was not re-running a fold over four days and a handful of regions,
  // which is nothing; it gates no fetch. Correctness at no measurable cost.
  // One evaluation of the event window, shared by the rail and the cards. The stale-cache pastness
  // guard has to be applied ONCE: if the rail and the pane each ran their own, a change to either
  // could leave a card describing a day the rail does not draw, or the reverse — and the pick badge
  // and the rail's pick flag would then point at different sets. The ordering and the cap are no
  // longer applied here at all; they arrive on `briefing.renderedEvents`.
  const { upcomingEvents, travelDayDates } = useMemo(() => {
    if (!briefing) return { upcomingEvents: [], travelDayDates: new Set() };
    const upcoming = selectUpcomingEvents(briefing);
    const dates = [...new Set(upcoming.map((e) => e.date))];
    return {
      upcomingEvents: upcoming,
      travelDayDates: new Set(dates.filter((d) => isTravelDate(d, travelRanges))),
    };
  }, [briefing, travelRanges]);

  // The served `allowedLocationIds` as a Set, on a body the server SHAPED by the reader's sub-region picks only.
  // The window cards (S5b-1, B2) and the heat spots (S5a) both ask it who is outside the picks.
  const servedAllowedIds = briefing?.allowedLocationIds;
  const allowedIdSet = useMemo(
    () => (isShaped(servedAllowedIds) ? new Set(servedAllowedIds) : null),
    [servedAllowedIds],
  );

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

  /**
   * The base's light: the away origin's (asked for here, only while away), else home's (asked for once by {@code App}
   * and handed in). Chosen HERE, once, so cards, map and masthead share one answer and home's time never prints under
   * an away origin whose light is loading or has failed (ux-findings-plan.md F1).
   */
  const away = useTodaysLightState(0, origin?.id ?? null, { enabled: Boolean(origin) });
  const baseValue = origin ? away.light : homeLight;
  const basePending = origin ? away.pending : homeLightPending;
  const baseLight = useMemo(() => ({ light: baseValue, pending: basePending }), [baseValue, basePending]);
  const awayLight = away.light;

  const windowCards = useMemo(
    () => (briefing
      ? buildWindowCards(
        upcomingEvents, briefing.days, todayStr, tomorrowStr, travelDayDates, effectiveReachById,
        {
          limitMinutes: reachLens.tier.limitMinutes,
          reachMeasured,
          // The lens's own default, which the origin has already moved — so the gate's starting
          // point and the far mark's meaning stay one judgement (`reachLens.js`'s module rule).
          defaultLimitMinutes,
          minRating: ratingLens.minRating,
          // The origin's scope, applied before either gate: away, a window is about ONE region,
          // and the lens then chooses within it. Null is home and changes nothing.
          origin,
          // Outside the reader's sub-regions (S5b-1): null unless the body is shaped.
          allowedIds: allowedIdSet,
          // Whether the reader holds a place in the origin's scope, for an emptied pool's line.
          locations,
          // The time each card prints: the base's, or a fallback (F1). Display only.
          base: baseLight,
          // The server's headline for each tier (R2), or null until a matching answer is held.
          reachVerdicts,
        },
        picksLocked,
      )
      : []),
    [briefing, upcomingEvents, travelDayDates, todayStr, tomorrowStr, effectiveReachById, reachMeasured,
      reachLens.tier.limitMinutes, defaultLimitMinutes,
      ratingLens.minRating, origin, picksLocked, allowedIdSet, reachVerdicts, locations, baseLight],
  );

  /**
   * The heat strip's thumbnails (up to eight), chronological and travel days included.
   *
   * <p>Derived after the cards and FROM them, because every word a thumbnail prints about a window
   * is already on that window's card — deriving them independently would give the strip and the
   * row it opens two chances to disagree about one night. Away days have no card and keep their
   * slot here, which is why the event list is the spine rather than the card list.
   *
   * <p>It replaces {@code railTiles} outright (plan D1, owner-confirmed 2026-08-18): the strip is
   * the rail's job done at the window list's own grain.
   */
  const heatStripCards = useMemo(
    () => (briefing
      ? withBaseTimes(buildHeatStripCards(
        upcomingEvents, windowCards, travelDayDates, briefing.days, todayStr,
      ), baseLight)
      : []),
    [briefing, upcomingEvents, windowCards, travelDayDates, todayStr, baseLight],
  );

  // The pane's ordered contents — the cards with the away days folded back in where they fall. It
  // is derived HERE rather than in the shell for the same reason the cards are: the away days and
  // the cards are two views of one event array, and a second evaluation of the travel filter is a
  // second chance for them to disagree about which days exist. Since M5 its one reader is the
  // empty-state line, which is a question about the pane and not about the cards — see the
  // module header for why that is still worth a derivation.
  const paneItems = useMemo(
    () => buildPaneItems(upcomingEvents, windowCards, travelDayDates),
    [upcomingEvents, windowCards, travelDayDates],
  );

  // The score rows every published form derives from: rating, displayVerdict, triage and the light
  // times are kept, the three Pro fields are not. Identity kept when unlocked.
  const scoreRows = useMemo(
    () => (scoresLocked ? stripScoreRows(rawScoreRows) : rawScoreRows),
    [rawScoreRows, scoresLocked],
  );

  // The name-keyed map (App's `briefingScores`, the heat-strip peek),
  // built from the SERVED rows so the lift to App/MapView/MapCallout can never carry a stripped field.
  const evaluationScores = useMemo(() => {
    if (scoreRows.length === 0) return EMPTY_SCORES;
    const next = new Map();
    for (const v of scoreRows) {
      if (!v.regionName || !v.locationName) continue;
      next.set(`${v.regionName}|${v.date}|${v.targetType}|${v.locationName}`, {
        locationName: v.locationName,
        rating: v.rating,
        fierySkyPotential: v.fierySkyPotential,
        goldenHourPotential: v.goldenHourPotential,
        summary: v.summary,
        triageReason: v.triageReason,
        triageMessage: v.triageMessage,
      });
    }
    return next;
  }, [scoreRows]);

  /**
   * The heat field's catalogue: one spot per joinable location, carrying one score per rendered
   * window. Derived HERE for the same reason the cards are — the strip, the row maps and the Map
   * tab are three views of one join, and three copies of it are three chances to disagree about
   * which locations exist.
   *
   * <p>Memoised on its real inputs (plan §5.4). The provider re-renders on every health SSE tick,
   * every poll and every focus event, and this walks the whole roster against the whole score
   * response; the prototype's unmemoised equivalent cost seconds per repaint.
   */
  const heatSpotList = useMemo(
    () => buildHeatSpots(locations, scoreRows, upcomingEvents, allowedIdSet),
    [locations, scoreRows, upcomingEvents, allowedIdSet],
  );

  /**
   * The kernel-ready points, keyed {@code date:targetType} — the same windows, each with its
   * unscored locations withdrawn. Separate from the catalogue because they are different shapes
   * for different consumers (P3's labels and P4's dark-sky filter want every spot; only the
   * kernel wants points), not because they change on different beats — they recompute together.
   */
  const heatPointSets = useMemo(
    () => buildHeatPointSets(heatSpotList, upcomingEvents),
    [heatSpotList, upcomingEvents],
  );

  /**
   * The unrated places per window, keyed like {@link heatPointSets} — what the Plan thumbnails and
   * the open row's field hatch as "not rated yet" (thin-sample plan F2).
   *
   * <p>⚠️ Empty until {@code scoresLoaded}: while {@code /evaluate/scores} is in flight (and for good
   * if it fails) {@code scoreRows} is empty, so every sky place would read as unrated and the hatch
   * would cover the whole map under a briefing that already rates the window. The same success-only
   * flag the strip's unscored mark uses.
   */
  const heatUnratedSets = useMemo(
    () => (scoresLoaded ? buildUnratedPointSets(heatSpotList, upcomingEvents) : EMPTY_POINT_SETS),
    [scoresLoaded, heatSpotList, upcomingEvents],
  );

  /**
   * The weather-stood places per window, keyed like {@link heatPointSets} — what the Plan
   * thumbnails and the open row's field hatch as "stood down" (big-seas plan F4), so the Plan and
   * the Map agree on stood ground. Solar windows with evidence only, {@code TIDE_MISALIGNED}
   * excluded ({@code stoodPointSetsOf}); a window with nothing stood has no entry.
   *
   * <p>⚠️ Empty until {@code scoresLoaded}, for the same reason as {@link heatUnratedSets}.
   */
  const heatStoodSets = useMemo(
    () => (scoresLoaded
      ? stoodPointSetsOf(buildHeatWindowStates(heatSpotList, upcomingEvents))
      : EMPTY_POINT_SETS),
    [scoresLoaded, heatSpotList, upcomingEvents],
  );

  /**
   * The Plan thumbnails' two grounds per window — the places outside the reader's sub-regions and every other
   * place — for a body the server SHAPED by their picks (S5b-1); an empty Map for everyone else, so a Pro, Admin
   * or flag-off thumbnail is handed nothing new. Built from the same place states the Map reads.
   */
  const heatGroundSets = useMemo(
    () => (allowedIdSet ? buildGroundSets(heatSpotList, upcomingEvents, scoresLoaded) : EMPTY_GROUND_SETS),
    [allowedIdSet, heatSpotList, upcomingEvents, scoresLoaded],
  );

  /**
   * The briefing's served {@code allowedLocationIds}: an array (possibly empty) on a response the server
   * SHAPED by this reader's sub-region picks, {@code null} on every other (Pro, Admin, enforcement off,
   * or no briefing yet). <b>"Shaped" is {@code Array.isArray} of this and nothing else</b> — never the
   * role, never a membership test against the list: an empty array is a shaped body with zero picks.
   * Memoised on the list itself so a re-render that changes nothing keeps the identity.
   */
  const rawAllowedIds = briefing?.allowedLocationIds;
  const allowedLocationIds = useMemo(
    () => (isShaped(rawAllowedIds) ? rawAllowedIds : null),
    [rawAllowedIds],
  );

  const value = useMemo(
    () => ({
      briefing, loading, heatStripCards, windowCards, paneItems, upcomingEvents,
      travelDayDates, evaluationScores, scoresLoaded, scoreRows,
      heatSpots: heatSpotList,
      heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets,
      reachById, todayStr, tomorrowStr, reachLens, reachVerdicts,
      ratingLens, homePlace, isPro, tideLocked, scoresLocked, picksLocked, driveLocked,
      // The origin and its two inputs. `effectiveReachById` is published beside `reachById` rather
      // than in place of it, because the two answer different questions and one consumer still
      // wants the home one: the planning area and the beyond line are statements about HOME, and
      // framing them from an away base would make "beyond 3h from home" a claim about Keswick.
      origin, setOrigin, regions, effectiveReachById, reachMeasured,
      comingUpLastSeenDate, setComingUpLastSeenAt, allowedLocationIds, baseLight, awayLight,
    }),
    [briefing, loading, heatStripCards, windowCards, paneItems, upcomingEvents,
      travelDayDates, evaluationScores, scoresLoaded, scoreRows,
      heatSpotList, heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets,
      reachById, todayStr, tomorrowStr, reachLens, reachVerdicts,
      ratingLens, homePlace, isPro, tideLocked, scoresLocked, picksLocked, driveLocked,
      origin, setOrigin, regions, effectiveReachById, reachMeasured,
      comingUpLastSeenDate, setComingUpLastSeenAt, allowedLocationIds, baseLight, awayLight],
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
