/** The Map's marker geometry and its "N of M shown" figures (mapview-split-plan.md M3). */
import { GLANCE_MINUTES } from './planningArea.js';
import { EMPTY_POINTS } from './mapViewModel.js';
import { isGatedIn } from './pickScope.js';
import { standDownFooterCount } from './mapStandDown.js';

/**
 * Every place's position for the camera's bounds, and the selected place's two azimuths on the window's date.
 *
 * @returns {{bounds: number[][], sunriseAzimuth: ?number, sunsetAzimuth: ?number}}
 */
export function buildMarkerGeometry({ locations, selectedLoc, date }) {
  const bounds = locations.map((loc) => [loc.lat, loc.lon]);

  const selectedDayData = selectedLoc?.forecastsByDate.get(date);
  const sunriseAzimuth = selectedDayData?.sunrise?.azimuthDeg ?? null;
  const sunsetAzimuth  = selectedDayData?.sunset?.azimuthDeg  ?? null;
  return { bounds, sunriseAzimuth, sunsetAzimuth };
}

/**
 * The counts footer's second line — "Beyond {@code N}h: …" in My area, or the whole-catalogue sentence otherwise
 * (README §9 "Count footer"). `heat.beyondRegionNames` is `WindowFirstMapPane` `beyondRegions(heatSpots, reachById)` —
 * the SAME test `planningArea.areaRegions` uses to build the scope itself, so the two can never name a region on both
 * sides. `GLANCE_MINUTES` is `planningArea`'s own constant — one source for the "3h" the plan requires.
 */
function secondCountLine(heatOffered, heatArea, heat) {
  if (!heatOffered) return null;
  if (!heatArea) return 'Everywhere — including regions beyond your usual drive';
  if (!heat?.beyondRegionNames?.length) return null;
  return `Beyond ${GLANCE_MINUTES / 60}h: ${heat.beyondRegionNames.join(' · ')}`;
}

/**
 * The scope-only pool and the figures read off it.
 *
 * @returns {{scopeBasePool: Array, scopeOwnCount: number, standFooterCount: number, countsSecondLine: ?string}}
 */
export function buildScopeCounts({
  heatOffered, heatArea, heat, activeStates, standGround,
}) {
  /**
   * The scope-only pool — "My area" or "Whole catalogue", before every OTHER filter (rating,
   * subject, drive, dark-sky). The counts footer's "of K" and the popover's own "N of M shown"
   * both read this, matching the design's `basePool()` (README "State"). Empty when there is no
   * catalogue at all, so the footer reads "0 of 0" on a fresh install rather than throwing.
   */
  const scopeBasePool = heatOffered
    ? ((heatArea ? heat?.areaSpots : heat?.spots) || EMPTY_POINTS)
    : EMPTY_POINTS;
  /** The scope pool's places that are the reader's own (not gated): the "of K" and the Map's `scopeCount`. */
  const scopeOwnCount = scopeBasePool.filter((spot) => !isGatedIn(activeStates, spot)).length;

  /**
   * The footer's ` · N stood down` (big-seas plan F3): the scope pool's places this window stood down
   * for the weather. Its own population, like the footer's other two numbers.
   * The cause word is not repeated here (it is named on the ground).
   */
  const standFooterCount = standDownFooterCount(scopeBasePool, standGround.entry?.stood);

  const countsSecondLine = secondCountLine(heatOffered, heatArea, heat);
  return {
    scopeBasePool, scopeOwnCount, standFooterCount, countsSecondLine,
  };
}

/** The counts the legend popover's footer (and the phone's hidden line) say: "N of M shown" and its clauses. */
export function buildLegendCountsProps({
  activeMapEvent, bigSeasChips, filterActiveCountWithDoor, noPicks, scopedOwnCount, scopeOwnCount, scopedRatedCount,
  standFooterCount, countsSecondLine,
}) {
  return {
    activeMapEvent,
    bigSeasCount: bigSeasChips.length,
    filterActiveCount: filterActiveCountWithDoor,
    counts: {
      noPicks, scopedOwnCount, scopeOwnCount, scopedRatedCount, standFooterCount,
    },
    secondLine: countsSecondLine,
  };
}
