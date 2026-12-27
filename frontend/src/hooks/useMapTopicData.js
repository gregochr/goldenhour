/** The hot-topic data the map draws: the chips on the window and the four-day grid (mapview-split-plan.md M7). */
import { useMemo } from 'react';
import { appNow } from '../utils/rewind.js';
import { fourDayGrid, mapScopeNames, topicsOnRow } from '../utils/mapTopics.js';
import { buildTopicIndex } from '../utils/windowFirstTopics.js';
import { scopeRegions } from '../utils/planOrigin.js';
import { EMPTY_POINTS } from '../utils/mapViewModel.js';
import { NO_HW_TICKS } from '../utils/mapViewConstants.js';

// The scope is the Plan tab's own list (`scopeRegions`, the heat strip's source), NOT the unique regions of
// `heat.areaSpots`: away from home an origin region with no heat spots empties `areaSpots`, which would read
// as "no filter" where Plan filters to that region. Empty (no filter) only while the area scope is off.
function useTopicScopeNames(enabled, spots, reachById, origin, heatArea) {
  return useMemo(
    () => mapScopeNames(
      enabled ? scopeRegions(spots, reachById, origin) : null,
      heatArea,
    ),
    [enabled, spots, reachById, origin, heatArea],
  );
}

/**
 * Topics come from the served `hotTopics` through the window index, never from `row.badges` (a filler or past row
 * has none). The scope is the area's region names (hot-topics-by-day-plan §1.5), the roster the rings join to is the
 * SCOPED catalogue - not `labelSpots`, which drops stood-down and star-floored places - and Big seas joins the FULL
 * roster by id.
 *
 * @returns {{topicIndex: Map, topicRoster: Array, locationsById: Map, topicChips: Array, topicGrid: ?object,
 *            pulldownHwTicks: Array}}
 */
export function useMapTopicData({
  hotTopics, heat, heatArea, reachById, origin, locations, activeMapEvent, palette, bigSeasDay, tideLocked,
  mapEvents, bigSeas, mapTodayStr, auroraNight,
}) {
  const topicIndex = useMemo(() => buildTopicIndex(hotTopics), [hotTopics]);
  const topicScopeNames = useTopicScopeNames(heat?.enabled, heat?.spots, reachById, origin, heatArea);
  const topicRoster = heat?.enabled ? ((heatArea ? heat.areaSpots : heat.spots) || EMPTY_POINTS) : locations;
  const locationsById = useMemo(() => new Map(locations.map((loc) => [loc.id, loc])), [locations]);
  const topicChips = useMemo(() => topicsOnRow({
    row: activeMapEvent,
    topicIndex,
    hotTopics,
    scopeNames: topicScopeNames,
    palette,
    bigSeasDay,
    roster: topicRoster,
    locationsById,
    // The tide at the light is Pro and Admin (tide-light-pro-plan.md): LITE's chips read as before.
    tideLight: !tideLocked,
  }), [activeMapEvent, topicIndex, hotTopics, topicScopeNames, palette, bigSeasDay, topicRoster, locationsById,
    tideLocked]);
  // The four-day strip (M2): desktop and tablet; the phone shows the same grid in the peek sheet (M4). Built from the same index and
  // scope as the chips, never from `row.badges`; no rows means no strip.
  // The clock the Big seas test reads is the one `bigSeasFor` reads (`appNow()`), re-evaluated each minute
  // (`gridClock`), so a Big seas bar cannot outlive the chip.
  const gridClock = Math.floor(appNow().getTime() / 60000);
  const topicGrid = useMemo(() => (fourDayGrid({
    events: mapEvents,
    topicIndex,
    hotTopics,
    scopeNames: topicScopeNames,
    palette,
    bigSeas,
    todayStr: mapTodayStr,
    activeRow: activeMapEvent,
    nightDate: auroraNight,
    now: new Date(gridClock * 60000),
    tideMarks: !tideLocked,
  })), [mapEvents, topicIndex, hotTopics, topicScopeNames, palette, bigSeas, mapTodayStr, activeMapEvent,
    auroraNight, gridClock, tideLocked]);
  // The daylight High-water times the big-seas chip's detail lists, each a button to its window: served by the grid
  // (`fourDayGrid`), never derived here; only while the grid has a Big seas row to hang them on.
  const pulldownHwTicks = topicGrid?.rows.some((topicRow) => topicRow.bigSeas) ? topicGrid.hwTicks : NO_HW_TICKS;
  return {
    topicIndex, topicRoster, locationsById, topicChips, topicGrid, pulldownHwTicks,
  };
}
