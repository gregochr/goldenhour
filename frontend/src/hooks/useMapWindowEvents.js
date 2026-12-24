/**
 * The window list's model (mapview-split-plan.md, step M10): the pool in scope, the event rows, and the verdicts read
 * off them. Every figure is served or a filter and select over served lists; nothing is rated here.
 */
import { useMemo } from 'react';
import { EMPTY_POINTS } from '../utils/mapViewModel.js';
import { buildEvVerdicts, regionNamesOf } from '../utils/mapVerdict.js';
import { scopePoolWithinReach } from '../utils/mapReach.js';
import { buildMapEvents } from '../utils/mapEvents.js';
import { withScopedSolarTimes, withSelectedPlaceTimes } from '../utils/mapScopedTime.js';
import { buildThinCounts } from '../utils/mapThinSample.js';
import { LAND_CLIP_MAX_ZOOM } from '../utils/heatHandover.js';
import { formatEventTimeUk } from '../utils/conversions.js';
import { isEventTimePast } from '../utils/briefingDisplay.js';

/**
 * The places the verdicts are about, and the same pool narrowed to the drive tier where the pill is reach-scoped.
 *
 * @returns {object} {@code verdictScopePool}, {@code regionsInScope}, {@code reachPool}, {@code reachVerdictSource}
 */
export function useMapScopePool({
  heat, heatArea, origin, reachScope, reachEntryFor, driveTierMeasured,
}) {
  // ── The scope pool ──
  /**
   * The region names in scope — "My area" or "Everywhere", before every OTHER filter
   * (map-landing-plan.md §3 L1, `docs/design/map-landing/README.md` §1).
   *
   * <p><b>Read off the scope pool, which is the point.</b> The design's first check is that
   * minimum rating, reach, subject and dark-sky must never move the verdict while the scope segment
   * must — so the tally's population is taken from the one pool that is already scope-only, the same
   * pool the counts footer reports as "of K". A reader hiding 3★ locations cannot turn a Maybe into
   * a Worth it, because no reader filter reaches this list at all.
   *
   * <p>⚠️ <b>Built from {@code heat?.enabled}, NOT from {@code heatOffered}</b>, and the difference
   * is a real defect this phase's review caught. {@code heatOffered} used to fold in
   * {@code !isAuroraMode} (until aurora heat A2 it gated whether the FIELD was drawable), and selecting any aurora night row sets
   * {@code eventType} to `AURORA`, so routing the verdict through it emptied the scope and silently
   * deleted the verdict from every SOLAR window in the list. Which regions are in the reader's scope
   * is a fact about geography and has nothing to do with which layer is currently painted. L2's
   * stepper ticks are exactly the case that would have exposed it: standing on an aurora row is when
   * both neighbours are solar and both ticks must be coloured.
   *
   * <p>⚠️ A plain {@code const}, <b>not</b> a {@code useMemo}. Hoisted with {@code mapEvents}
   * (§3 M5 task 1), and ahead of it since {@code withScopedSolarTimes} reads this pool, to sit
   * BEFORE the {@code if (!date || locations.length === 0)} early return a few hundred lines
   * down; a {@code useMemo} there would be a conditional hook — that is
   * the trap {@code scopedRatedCount}'s own doc block records having already paid for once, in a
   * lint error and a "rendered fewer hooks" failure — but a plain {@code const} pays no such cost
   * on either side of that line. The work is a `Set` over ~50 spots.
   */
  const verdictScopePool = heat?.enabled
    ? ((heatArea ? heat?.areaSpots : heat?.spots) || EMPTY_POINTS)
    : EMPTY_POINTS;
  const regionsInScope = useMemo(() => regionNamesOf(verdictScopePool), [verdictScopePool]);
  /**
   * The scope pool narrowed to the places inside the active drive tier (reach-scoped-card-plan R3), or the pool itself
   * when the pill is not reach-scoped. The ONE population the scoped pill's tally, its rated count and its region
   * names describe: the Plan's own gate over the scope segment's pool, so "WORTH IT · Lakes +1" and "· 3 rated"
   * are about the same places the tier answer was computed for.
   */
  // Away, the server's answer is the ORIGIN region's alone (reach-scoped-card-plan D3: an away card never re-ranks other
  // regions). It is therefore true of the Map only while the scope is that region (My area); at Everywhere it would say
  // "Poor · The Peak · within 2h30" over a field that draws and counts the neighbouring regions too. So away at
  // Everywhere the pill keeps the served verdict, with no scope words. Home is unaffected.
  const reachActive = reachScope != null && (origin == null || (heatArea && Boolean(heat?.hasHome)));
  const reachPool = useMemo(() => {
    if (!reachActive) return verdictScopePool;
    // Away, narrowed to the origin region itself: the base-to-everywhere drive map reaches into neighbours.
    const own = origin ? verdictScopePool.filter((spot) => spot?.regionName === origin.name) : verdictScopePool;
    return scopePoolWithinReach(own, reachEntryFor, reachScope.tierMinutes, driveTierMeasured);
  }, [reachActive, reachScope, origin, verdictScopePool, reachEntryFor, driveTierMeasured]);
  /** The regions in scope AND in reach, which the scoped pill's tally counts (its {@code scopedRegionCount}). */
  const reachRegionsInScope = useMemo(() => regionNamesOf(reachPool), [reachPool]);
  /** The reach answer {@code buildEvVerdicts} reads, or null when the pill is not reach-scoped. */
  const reachVerdictSource = useMemo(
    () => (reachActive ? { ...reachScope, regionsInScope: reachRegionsInScope } : null),
    [reachActive, reachScope, reachRegionsInScope],
  );
  return {
    verdictScopePool, regionsInScope, reachPool, reachVerdictSource,
  };
}

/**
 * The Map tab's single chronological event list — map-tab-v2-plan.md §3 P6, replacing the
 * date strip, the event pills and the in-map window select.
 *
 * <p>Memoised on its real inputs (performance-review-2026-10 P4e, F20), so every memo downstream
 * of it can hit. ⚠️ <b>Time is an input.</b> {@code buildMapEvents} reads the app clock
 * ({@code now = appNow()}, and {@code isEventTimePast} per row), so two ticks stand in for it:
 * {@code hwExpiryTick}, which the High-water deadline timer bumps when that row's window ends, and
 * {@code pastTick}, bumped by {@code usePastnessTimer} at the next instant the builder's answer can change
 * ({@code mapEvents.nextClockBoundary}: an afterglow expiry, a Big seas window end, UK midnight).
 * Between boundaries the memos hold, however many renders happen.
 *
 * @returns {object} {@code servedMapEvents} and {@code noForecastAtAll}
 */
export function useMapEventRows({
  heat, forecastDates, pastSolarWindows, mapTodayStr, auroraNight, liveNightOffered, auroraAvailableDates,
  isAstroMode, isAuroraMode, eventType, nightDate, astroAvailableDates, astroConditionsByDate, auroraNightRows,
  role, bigSeas, clockTicks, locations,
}) {
  const { hwExpiryTick, pastTick } = clockTicks;
  // Whether NO location holds any forecast row at all — the aurora-only tab's state (`App` offers the
  // pane then on a real alert alone). A hides-only forecast has hourly rows, so it is NOT this state.
  const noForecastAtAll = useMemo(
    () => locations.every((loc) => !(loc.forecastsByDate?.size > 0)),
    [locations],
  );
  const nightOnScreen = useMemo(
    () => ((isAstroMode || isAuroraMode) ? { eventType, date: nightDate } : null),
    [isAstroMode, isAuroraMode, eventType, nightDate],
  );
  const eventAuroraDates = useMemo(
    () => (liveNightOffered ? [...auroraAvailableDates, auroraNight] : auroraAvailableDates),
    [liveNightOffered, auroraAvailableDates, auroraNight],
  );
  const servedMapEvents = useMemo(() => buildMapEvents({
    solarWindows: heat?.windows || [],
    tideByWindow: heat?.tideByWindow,
    isEventTimePast,
    forecastDates,
    pastSolarWindows,
    todayStr: mapTodayStr,
    // D-14 (`utils/mapEvents.js`'s module doc): only nights not yet over become rows. The night in
    // progress is `auroraNight`, the SAME value `App` hands `resolveMapDate`, so the two agree on
    // which nights are over; and the night on screen keeps its row once it ends, so the pill never
    // reads "No forecast" over stars this map is still painting for it. That exception is a row
    // `App` would refuse, which is why `selectEvRow` forwards only `isForwardableRow` rows.
    currentNightDate: auroraNight,
    nightOnScreen,
    astroAvailableDates,
    astroConditionsByDate,
    auroraAvailableDates: eventAuroraDates,
    auroraResultsByDate: auroraNightRows,
    isLite: role === 'LITE_USER',
    formatTimeUk: formatEventTimeUk,
    bigSeas,
  // `hwExpiryTick` and `pastTick` are the clock (see above); neither is read inside the body, which is the
  // one thing this directive excuses. It is line-level, on the deps array's opening bracket (where the rule
  // reports the pair); the rule reports a missing dependency there too, so keep this list matched to the body.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [heat?.windows, heat?.tideByWindow, forecastDates, pastSolarWindows, mapTodayStr,
    auroraNight, nightOnScreen, astroAvailableDates, astroConditionsByDate, eventAuroraDates,
    auroraNightRows, role, bigSeas, hwExpiryTick, pastTick]);
  return { servedMapEvents, noForecastAtAll };
}

/**
 * The rows with their clock times scoped to the reader's base, then to the selected place.
 *
 * @returns {object} {@code mapEvents}
 */
export function useScopedMapEvents({
  eventRows, scopePool, locations, baseLight, selectedLoc, slotIndex, scoreIndex,
}) {
  const { servedMapEvents } = eventRows;
  const { verdictScopePool } = scopePool;
  /**
   * The same rows, each solar row's clock time the reader's BASE time (home, or the away origin), else the card's, else
   * the scope pool's earliest (`utils/mapScopedTime.js`, ux-findings-plan.md F1). Display only: the elapsed test stays
   * on the served instant.
   */
  const unselectedMapEvents = useMemo(() => withScopedSolarTimes({
    events: servedMapEvents, spots: verdictScopePool, locations, formatTimeUk: formatEventTimeUk, base: baseLight,
  }), [servedMapEvents, verdictScopePool, locations, baseLight]);
  /** With a place selected, that place's own times; with none, the list above itself (same identity). */
  const mapEvents = useMemo(() => withSelectedPlaceTimes({
    events: unselectedMapEvents, selected: selectedLoc, slotIndex, scoreIndex, formatTimeUk: formatEventTimeUk,
  }), [unselectedMapEvents, selectedLoc, slotIndex, scoreIndex]);
  return { mapEvents };
}

/**
 * Each row's verdict, and the thin-sample count beside it.
 *
 * @returns {object} {@code evVerdicts} and {@code thinCounts}
 */
export function useMapVerdicts({
  scopedEvents, scopePool, regionVerdictIndex, shaped, shapedLeadIndex, heat,
}) {
  const { mapEvents } = scopedEvents;
  const {
    verdictScopePool, regionsInScope, reachPool, reachVerdictSource,
  } = scopePool;

  /**
   * Each solar EV row's verdict, the region it names, and how many other in-scope regions share its
   * tier — keyed by row id (map-landing-plan.md §3 L1).
   *
   * <p>A thin wrapper over {@code utils/mapVerdict.buildEvVerdicts}, which holds the guards, the
   * night-row rule and the keying so a test can reach them without a component — the correction the
   * doors series' own no-caller-yet phase was given at review.
   *
   * <p>Memoised on {@code mapEvents}, itself memoised, so the identity holds between renders (P4e).
   *
   * <p>Read by the window control's verdict cell, its medallion and its two stepper ticks
   * (map-landing-plan.md §3 L2).
   */
  const evVerdicts = useMemo(() => buildEvVerdicts({
    events: mapEvents,
    index: regionVerdictIndex,
    regionsInScope,
    // A shaped body carries no region mean to rank by (the server strips it), so the lead region comes
    // served; `null` for everyone else keeps the pick exactly as it was.
    shapedLeads: shaped ? shapedLeadIndex : null,
    reach: shaped ? null : reachVerdictSource,
  }), [mapEvents, regionVerdictIndex, regionsInScope, shaped, shapedLeadIndex, reachVerdictSource]);

  /**
   * The pill's `· N rated` per solar row — rated sky places in the SCOPE pool, shown only on a thin
   * sample (thin-sample plan F4; `utils/mapThinSample.js` states the population and the gate).
   */
  const thinCounts = useMemo(() => buildThinCounts({
    events: mapEvents,
    verdicts: evVerdicts,
    windowStates: heat?.windowStates,
    scopePool: verdictScopePool,
    // A reach-scoped verdict (R3) is about the places inside the tier, so its rated count is over those.
    reachPool,
  }), [mapEvents, evVerdicts, heat, verdictScopePool, reachPool]);
  return { evVerdicts, thinCounts };
}

/**
 * What a shaped (free, picks-applied) body says about its picks; all null for everyone else.
 *
 * @returns {object} {@code regionPicks}, {@code legendPicks}, {@code doorFacts}, {@code regionPickCounts}
 */
export function useShapedPickFacts({
  shaped, heat, heatOffered, zoom,
}) {
  /**
   * The picks across each region (S5a-2), for a shaped body only: `pickGeography.regionPickSummaries`, from the
   * served ids and each place's served sub-region. Null for every Pro, Admin and flag-off reader.
   */
  const regionPicks = shaped ? (heat?.regionPicks ?? null) : null;
  /**
   * The key's facts for a shaped body (S5a), drawn by the desktop legend panel and the phone's Layers section
   * alike, and only while the veil and outline are actually drawn (the land clip is live below
   * LAND_CLIP_MAX_ZOOM). Null for everyone else.
   */
  const legendPicks = heatOffered && shaped && zoom < LAND_CLIP_MAX_ZOOM
    ? { allowed: heat.allowedCount ?? 0, total: (heat.spots || []).length } : null;
  /**
   * The doors' served counts (S5a-3), shaped bodies only: every place and sub-region the roster holds, the places the
   * picks cover, and the sub-regions the server applies (the picked ones, never the limit).
   */
  const doorFacts = useMemo(() => {
    if (!regionPicks) return null;
    let subRegionCount = 0;
    let picked = 0;
    for (const summary of regionPicks.values()) {
      subRegionCount += summary.subRegions.length;
      picked += summary.pickedNames.length;
    }
    return {
      total: (heat?.spots || []).length, subRegionCount, allowed: heat?.allowedCount ?? 0, picked,
    };
  }, [regionPicks, heat?.spots, heat?.allowedCount]);
  /** Each region's count of picked sub-regions, for the labels' third line; null unshaped. */
  const regionPickCounts = useMemo(() => (regionPicks
    ? new Map([...regionPicks].map(([name, summary]) => [name, summary.pickedNames.length])) : null),
  [regionPicks]);
  return {
    regionPicks, legendPicks, doorFacts, regionPickCounts,
  };
}
