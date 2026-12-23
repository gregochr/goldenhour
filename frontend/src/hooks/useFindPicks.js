import { useMemo } from 'react';
import { mapFindWindowsOf } from '../utils/shellDerivations.js';

/**
 * What a pick in Find does (find-and-favourites-plan.md F1): on the screen it opens the map or a sheet, or moves the origin, over
 * the map view it goes to the Map pane's own channel. Find closes because every route here takes it down (the shell's
 * {@code closeShellLayers}, or the dialog's own close).
 *
 * <p>No effects. The {@code areaFromFindRef} is the shell's, which reads it for focus return and clears it.
 *
 * @param {object} input
 * @param {Array<object>} input.heatStripCards
 * @param {?string[]} input.forecastDates the dates the map's window control reaches
 * @param {boolean} input.mapOpen
 * @param {function(): void} input.overtake a press on the map, against a waiting Ask pick
 * @param {?function} input.onFindOnMap the Map pane's channel
 * @param {{current: boolean}} input.areaFromFindRef
 * @param {function} input.openSheetLayer
 * @param {function({id: *, name: string}): void} input.openPlace opens the map on a place picked from the screen
 * @param {function} input.openWindowOnMap
 * @param {?function} input.setOrigin
 * @param {function} input.setAreaSheet
 * @returns {{mapFindWindows: Array<object>, pickFindLocation: function, pickFindWindow: function,
 *   pickFindRegion: function, pickFindArea: function}}
 */
export default function useFindPicks({
  heatStripCards, forecastDates, mapOpen, overtake, onFindOnMap, areaFromFindRef, openSheetLayer, openPlace,
  openWindowOnMap, setOrigin, setAreaSheet,
}) {
  /** The windows Find offers on the Map: only those the map's own window control can reach. */
  const mapFindWindows = useMemo(
    () => mapFindWindowsOf(heatStripCards, forecastDates),
    [heatStripCards, forecastDates],
  );
  /** A Find pick on the map view: a press on the map, so it overtakes a waiting Ask pick, then goes to the pane. */
  const findOnMap = (pick) => {
    overtake();
    onFindOnMap?.(pick);
  };
  /**
   * A place picked in Find, by context. The screen: the map view on that place (one-place-card-plan.md §6). The map
   * view: fly there and open its card, through the Map pane's own channel.
   */
  const pickFindLocation = (spot) => {
    if (mapOpen) {
      findOnMap({ kind: 'location', id: spot.id ?? null, name: spot.name });
      return;
    }
    openPlace(spot);
  };
  /**
   * A window picked in Find (G2a): the Map with that window selected, from any tab. On the Map it is selected in place;
   * from the screen it goes through the Map door and records the arrival, so Back returns to the tab it left.
   */
  const pickFindWindow = (key) => {
    openWindowOnMap(key);
  };
  /**
   * A region picked in Find. The screen plans from it (the origin moves, as ever); the Map only pans and
   * frames it, and never calls {@code setOrigin}, because an origin move reaches the rings and every drive time.
   */
  const pickFindRegion = (region) => {
    if (mapOpen) {
      findOnMap({ kind: 'region', name: region.name });
      return;
    }
    openSheetLayer(null);
    setOrigin?.(region);
  };
  /**
   * An area picked in Find. The screen: its sheet. The map view: fly
   * to it and apply the named-spot lens, through the Map pane's own channel; the pick carries member ids, and the map
   * resolves them to names against its own roster.
   */
  const pickFindArea = (area) => {
    if (mapOpen) {
      findOnMap({ kind: 'area', id: area.id, name: area.name, ids: area.locationIds });
      return;
    }
    areaFromFindRef.current = true;
    openSheetLayer(null);
    setAreaSheet(area);
  };
  return {
    mapFindWindows, pickFindLocation, pickFindWindow, pickFindRegion, pickFindArea,
  };
}
