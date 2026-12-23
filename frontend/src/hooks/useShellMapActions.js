import useFindKeys from './useFindKeys.js';
import useFindPicks from './useFindPicks.js';
import { useMemo } from 'react';
import { weekBestOf } from '../utils/weekBest.js';
import { areaMapWindow } from '../utils/areaFind.js';

/** Find and every other door from This week onto the map. */
export default function useShellMapActions(input) {
  const {
    doors, HOME_AND_PLACE, operationsShown, layers, stackedOverLayer, guideModal, shellRef, view, p, data, overtake,
    sheetFromFindRef, areaFromFindRef, areaFind,
  } = input;
  const { showOnMap, openMap } = doors;
  const {
    searchSeed, setSearchSeed, setLensPopover, sheetSpot, sheetKey, areaSheet, openSheetLayer, setAreaSheet,
  } = layers;
  const { mapOpen } = view;
  const { onFindOpenChange, forecastDates, onFindOnMap } = p;
  const { heatStripCards, setOrigin, heatSpots, todayStr } = data;
  /**
   * A window opened on the Map (G2a, glance-to-map-plan.md): a Glance card, a lane's tap-through and a warning lane
   * all land here. The window selects on the Map through the one {@code kind: 'event'} door ({@link showOnMap}, which
   * closes the Plan dialogs first and merges the live lens), and the tapped topic, when there is one, rides it so the
   * Map selects that chip.
   *
   * <p>The view's own Back layer is the way back (D3): Back, Escape and ✕ return the reader to the card they pressed.
   * Pressed while the view is already open (a Find pick) it re-targets the window and pushes nothing. With no Map door
   * (no forecast) the press does nothing, as the Map has nothing to show.
   *
   * @param {string}  key       the `date:TYPE` window key
   * @param {?string} topicType the tapped lane's HotTopic type, or null
   */
  const openWindowOnMap = (key, topicType = null) => {
    if (!showOnMap) return;
    const [date, eventType] = String(key).split(':');
    if (!date || !eventType) return;
    showOnMap({
      kind: 'event', date, eventType, frame: HOME_AND_PLACE,
      ...(topicType ? { topicType: String(topicType).toUpperCase() } : {}),
    });
  };
  /** Find is not offered on Operations, where the masthead is hidden under it. */
  const findOffered = !operationsShown;
  // The key, the report to the map and focus after closing: `useFindKeys` (its three effects stay in this slot).
  const openFind = useFindKeys({
    searchSeed, setSearchSeed, findOffered, stackedOverLayer, guideModal, setLensPopover, shellRef, mapOpen,
    onFindOpenChange, sheetSpot, sheetKey, areaSheet,
  });
  // What a pick in Find does, on the screen and over the map view.
  const {
    mapFindWindows, pickFindLocation, pickFindWindow, pickFindRegion, pickFindArea,
  } = useFindPicks({
    heatStripCards, forecastDates, mapOpen, overtake, onFindOnMap, sheetFromFindRef, areaFromFindRef, openSheetLayer,
    openWindowOnMap, setOrigin, setAreaSheet,
  });
  /**
   * A Your places chip with a window to open (D15): the map view on that window, focused on the place, or on the
   * area's spots as the named-spot lens (the same lens the area sheet's foot uses).
   *
   * @param {{window: {date: string, eventType: string}, focus: object, from: ?Element}} request
   */
  const openYourPlace = ({ window: win, focus, from }) => {
    if (focus?.kind === 'area') {
      const members = new Set(focus.area.locationIds);
      const names = heatSpots.filter((spot) => members.has(spot.id)).map((spot) => spot.name);
      openMap({ window: win, focus: { kind: 'names', focusNames: names }, from });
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
  /** The bar's best button: the map view on that window, framing home and the pick's place, focus returning to it. */
  const openWeekBest = (event) => {
    if (!weekBest) return;
    openMap({
      window: { date: weekBest.date, eventType: weekBest.eventType },
      focus: weekBest.locationId != null
        ? { kind: 'location', id: weekBest.locationId, name: weekBest.place }
        : null,
      from: event.currentTarget,
      frame: HOME_AND_PLACE,
    });
  };
  /** The area sheet's foot: the Map on the area's best window, with the area's spots as the named-spot lens. */
  const showAreaOnMap = (area) => {
    const target = areaMapWindow(heatStripCards, areaFind.outlook?.get(area.id));
    if (!target) return;
    const members = new Set(area.locationIds);
    const names = heatSpots.filter((spot) => members.has(spot.id)).map((spot) => spot.name);
    setAreaSheet(null);
    openMap({
      window: { date: target.date, eventType: target.targetType },
      focus: { kind: 'names', focusNames: names },
    });
  };
  return {
    findOffered, openFind, openYourPlace, weekBest, openWeekBest, openWindowOnMap, mapFindWindows, pickFindRegion,
    pickFindWindow, pickFindLocation, pickFindArea, showAreaOnMap,
  };
}
