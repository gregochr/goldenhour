import { useMemo } from 'react';
import { weekBestOf } from '../utils/weekBest.js';
import { areaMapWindow } from '../utils/areaFind.js';
import { HOME_AND_PLACE } from '../utils/shellTables.js';

/** The names of the spots that are the area's members, in the spots' order. */
function spotNamesOf(heatSpots, area) {
  const members = new Set(area.locationIds);
  return heatSpots.filter((spot) => members.has(spot.id)).map((spot) => spot.name);
}

/**
 * `WindowFirstShell`'s doors onto the map from This week: a Your places chip, the week's best and the area sheet's
 * foot (`shell-app-split-plan.md` F6).
 *
 * @param {object} input
 * @param {Array<{id: *, name: string}>} input.heatSpots
 * @param {function} input.openMap
 * @param {?function} input.showOnMap absent with no map door
 * @param {Array<object>} input.heatStripCards
 * @param {?Array<string>} input.forecastDates
 * @param {string} input.todayStr
 * @param {{outlook: ?Map}} input.areaFind
 * @param {function} input.setAreaSheet
 * @returns {{openYourPlace: function, weekBest: ?object, openWeekBest: function, showAreaOnMap: function}}
 */
export default function useShellWeekDoors({
  heatSpots, openMap, showOnMap, heatStripCards, forecastDates, todayStr, areaFind, setAreaSheet,
}) {
  /**
   * A Your places chip with a window to open (D15): the map view on that window, focused on the place, or on the
   * area's spots as the named-spot lens (the same lens the area sheet's foot uses).
   *
   * @param {{window: {date: string, eventType: string}, focus: object, from: ?Element}} request
   */
  const openYourPlace = ({ window: win, focus, from }) => {
    if (focus?.kind === 'area') {
      openMap({ window: win, focus: { kind: 'names', focusNames: spotNamesOf(heatSpots, focus.area) }, from });
      return;
    }
    openMap({ window: win, focus, from, frame: HOME_AND_PLACE });
  };
  /**
   * The week's best, named in This week's bar (screen-spec.md D3): the card whose served pick is the Best bet, within
   * the days this screen shows. Withheld with no map door (the press goes to the map) and, by the card's own pick,
   * for a Lite reader or an origin that has scoped the pick away. Never ranked here (`utils/weekBest.js`).
   */
  const weekBest = useMemo(
    () => (showOnMap ? weekBestOf(heatStripCards, forecastDates, todayStr) : null),
    [showOnMap, heatStripCards, forecastDates, todayStr],
  );
  /**
   * The bar's best button: the map view on that window, framing home and the place the line names, focus returning to
   * it. A line that names an area names no place, so the map opens none either (no best bet on arrival).
   */
  const openWeekBest = (event) => {
    if (!weekBest) return;
    openMap({
      window: { date: weekBest.date, eventType: weekBest.eventType },
      focus: weekBest.place == null
        ? null
        : { kind: 'location', id: weekBest.locationId, name: weekBest.place },
      from: event.currentTarget,
      frame: HOME_AND_PLACE,
      noBestBet: weekBest.place == null,
    });
  };
  /** The area sheet's foot: the Map on the area's best window, with the area's spots as the named-spot lens. */
  const showAreaOnMap = (area) => {
    const target = areaMapWindow(heatStripCards, areaFind.outlook?.get(area.id));
    if (!target) return;
    const names = spotNamesOf(heatSpots, area);
    setAreaSheet(null);
    openMap({
      window: { date: target.date, eventType: target.targetType },
      focus: { kind: 'names', focusNames: names },
    });
  };
  return { openYourPlace, weekBest, openWeekBest, showAreaOnMap };
}
