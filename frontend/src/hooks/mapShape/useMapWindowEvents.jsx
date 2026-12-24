import { useMemo } from 'react';
import { EVENT_KIND, buildMapEvents, findEvIndex, nightLabel } from '../../utils/mapEvents.js';
import { isEventTimePast } from '../../utils/briefingDisplay.js';
import { formatEventTimeUk } from '../../utils/conversions.js';
import { isStillCurrent } from '../../utils/mapDates.js';
import { appNow } from '../../utils/rewind.js';
import { auroraUpsellLabel } from '../../components/shared/ProUpsell.jsx';
import { tooltipEventLabel, withScopedSolarTimes, withSelectedPlaceTimes } from '../../utils/mapScopedTime.js';
import { buildEvVerdicts } from '../../utils/mapVerdict.js';
import { LAND_CLIP_MAX_ZOOM } from '../../utils/heatHandover.js';
import { buildThinCounts } from '../../utils/mapThinSample.js';
import { betterNextWindow, landingRows } from '../../utils/mapLanding.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapWindowEvents({
  clockStateOut, datesOut, fieldOut, isMobile, nightOut, nightRowsOut, nightRunsOut, props, ratingsOut, role,
  windowStateOut, zoom,
}) {
  const { astroAvailableDates, auroraAvailableDates, auroraNight, auroraNightsServed } = nightOut;
  const { astroConditionsByDate, astroPreviewDates, auroraPreviewDates, auroraResultsByDate } = nightRunsOut;
  const { auroraNightRows, liveNightOffered, reachPool, reachVerdictSource } = nightRowsOut;
  const {
    baseLight, bigSeas, forecastDates, heat, locations, pastSolarWindows, regionVerdictIndex, scoreIndex,
    shapedLeadIndex, slotIndex,
  } = props;
  const { eventType, nightDate } = windowStateOut;
  const { heatOffered, isAstroMode, isAuroraMode, shaped } = fieldOut;
  const { hwExpiryTick, pastTick } = clockStateOut;
  const { mapTodayStr } = datesOut;
  const { regionsInScope, selectedLoc, verdictScopePool } = ratingsOut;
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
  /**
   * The Lite aurora Pro door: the soonest served night, labelled the way the Pro row for it is. D-14's rule
   * (`isNightOffered`): while the served current night has not ended every served night stays (last night
   * until dawn); once `currentNightEndsAt` has passed, nights before today go. A null end never ends it.
   * A filter and a select over a served list; nothing is rated here.
   */
  const auroraDoor = (() => {
    if (role !== 'LITE_USER') return null;
    const { nights, currentNightEndsAt } = auroraNightsServed;
    const ended = !isStillCurrent(currentNightEndsAt, appNow());
    const soonest = nights.find((night) => !ended || night >= mapTodayStr);
    if (!soonest) return null;
    return { label: auroraUpsellLabel(nightLabel(soonest, mapTodayStr)) };
  })();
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
  /**
   * The night rows whose served rows the window control's preview has NOT answered — still in
   * flight, or failed with nothing earlier to keep — by EV row id, for the callout's every-window
   * strip: its cell for one of these reads "…", never the "—" that says this location is not rated
   * that night.
   *
   * <p>⚠️ <b>Only nights the preview actually asks about</b> — {@code astroPreviewDates}/
   * {@code auroraPreviewDates}, the same two lists its effects fetch, so the two cannot drift. A
   * night outside them is never fetched by the preview, so it is never pending — marking it would
   * leave "…" beside it for good. Its cell reads "—" unless it is the window on screen;
   * `MapCallout`'s strip note says why.
   *
   * <p>A plain {@code const}, built fresh every render for the reason {@code mapEvents} above is:
   * that list is itself new on every render. ⚠️ Hoisted alongside {@code mapEvents} above (§3 M5
   * task 1) to sit BEFORE the {@code if (!date || locations.length === 0)} early return a few
   * hundred lines down — harmless to compute unconditionally, since it is not a hook.
   */
  const pendingNightRowIds = new Set(mapEvents
    .filter((row) => (row.kind === EVENT_KIND.ASTRO
      ? astroPreviewDates.includes(row.date) && !astroConditionsByDate.has(row.date)
      : row.kind === EVENT_KIND.AURORA
        && auroraPreviewDates.includes(row.date) && !auroraResultsByDate.has(row.date)))
    .map((row) => row.id));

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

  /**
   * Your next two solar windows (map-landing-plan.md §3 L4's row selection, kept after the card was
   * removed by map-landing-nocard-plan.md P1) — one call into the pure {@code utils/mapLanding.landingRows}.
   * Read by the phone peek sheet's Windows heading ({@code landingHeader(nextTwo)}) and by the window
   * pill's "is better" line ({@code betterNext} below).
   *
   * <p>Built fresh every render, like {@code mapEvents} and {@code evVerdicts} above and for the
   * identical reason: {@code mapEvents} is a new array on every render, so a memo listing it could
   * never hit.
   */
  const nextTwo = landingRows({ events: mapEvents, verdicts: evVerdicts });

  /** Which EV row is "now showing" — derived from `eventType`/`nightDate`, never a second store. */
  const activeEvIndex = findEvIndex(mapEvents, eventType, nightDate);

  /**
   * The window pill's "<day> <event> is better" line (map-landing-nocard-plan.md §2, P2). Withheld on a
   * phone by not being computed (D3): the pill has no room there and the stepper ticks carry the tier.
   */
  const betterNext = isMobile ? null : betterNextWindow({
    rows: nextTwo, activeIndex: activeEvIndex, thinCounts,
  });

  /**
   * The active EV row's label+time, for {@code MapLabels}' hover tooltip "event" line
   * (`docs/design/map-tab-v2/README.md` "Interactions & behaviour": "Tooltip: name, event, N★
   * verdict, region · drive · Bortle"). Read straight off the row the window control itself shows
   * as current, so the tooltip can never name a different window than the pill does.
   */
  const mapEventLabel = (() => {
    const row = mapEvents[activeEvIndex];
    if (!row) return '';
    return tooltipEventLabel({
      row, selected: selectedLoc, locations, slotIndex, scoreIndex, formatTimeUk: formatEventTimeUk,
    });
  })();

  /** The row `MapCallout`'s verdict block and "every window" strip treat as "now showing" — the
   * SAME row the pill/tooltip above already read off `activeEvIndex`, never a second lookup. */
  const activeMapEvent = mapEvents[activeEvIndex] ?? null;
  const activeMapEventId = activeMapEvent?.id ?? null;

  return {
    activeEvIndex, activeMapEvent, activeMapEventId, auroraDoor, betterNext, doorFacts, evVerdicts, legendPicks,
    mapEventLabel, mapEvents, nextTwo, pendingNightRowIds, regionPickCounts, regionPicks, thinCounts,
  };
}