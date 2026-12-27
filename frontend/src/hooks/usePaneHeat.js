import { useMemo } from 'react';
import { buildPaneHeat, buildPastHeat, buildServedWindowStates } from '../utils/paneHeat.js';

/**
 * The Map pane's `heat` prop, memoised as one object because `MapView` is `React.memo`: a fresh literal every render
 * would defeat it, and the pane re-renders on every provider tick. The past windows' half and the served place states
 * are memoised apart, so that each is rebuilt only when its own inputs move.
 *
 * @param {object} plan the window-first briefing context's value
 * @param {object} args
 * @param {Array<object>} args.locations the enabled locations, with their forecast rows
 * @param {Array<object>} args.pastSolarWindows the past windows those locations hold rows for
 * @param {Map} args.tideByWindow the briefing's served tide per window
 * @returns {object} the `heat` prop, built by {@link buildPaneHeat}
 */
export function usePaneHeat(plan, { locations, pastSolarWindows, tideByWindow }) {
  const {
    heatSpots, heatPointSets, heatStripCards, upcomingEvents, reachById, homePlace, todayStr, origin,
    effectiveReachById, scoresLoaded, allowedLocationIds, homeSettingsVersion = 0, driveTimesVersion = 0,
  } = plan;

  const pastHeat = useMemo(
    () => buildPastHeat({
      heatStripCards, pastSolarWindows, locations, todayStr, allowedLocationIds,
    }),
    [heatStripCards, pastSolarWindows, locations, todayStr, allowedLocationIds],
  );

  // Place states per served window (thin-sample plan F4), beside the briefing's own point sets.
  // ⚠️ Withheld until the scores have SUCCESSFULLY loaded (`scoresLoaded`): `scoreRows` is empty while
  // `/evaluate/scores` is pending and stays empty if it fails, so every sky place would read
  // "unrated" and the hatch (and the pill's rated count) would claim a forecast nobody has looked at.
  // A past window is built from the forecast rows alone and is unaffected.
  const servedWindowStates = useMemo(
    () => buildServedWindowStates(scoresLoaded, heatSpots, upcomingEvents),
    [scoresLoaded, heatSpots, upcomingEvents],
  );

  return useMemo(
    () => buildPaneHeat({
      heatSpots, heatPointSets, servedWindowStates, heatStripCards, pastHeat, tideByWindow, reachById, homePlace,
      todayStr, origin, effectiveReachById, allowedLocationIds, homeSettingsVersion, driveTimesVersion,
    }),
    [heatSpots, heatPointSets, servedWindowStates, heatStripCards, pastHeat, tideByWindow, reachById, homePlace,
      todayStr, origin, effectiveReachById, allowedLocationIds, homeSettingsVersion, driveTimesVersion],
  );
}
