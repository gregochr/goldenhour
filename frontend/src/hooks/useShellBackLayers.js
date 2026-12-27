import useBackLayer from './useBackLayer.js';
import { formatMapRoute } from '../utils/mapRoute.js';

/**
 * The shell's first four Back layers, in this order: the spot list, the area sheet, the map view and Find
 * (`shell-app-split-plan.md` F4). Ask's layer is the shell's own, registered later.
 *
 * @param {object} input
 * @param {?object} input.sheetCard the card the spot list shows, or null
 * @param {function} input.openSheetLayer opens or (given null) closes the spot list
 * @param {?object} input.areaSheet the area sheet's entry, or null
 * @param {function} input.setAreaSheet
 * @param {boolean} input.mapOpen whether the map view is up
 * @param {object} input.mapRoute the view's route, which is its address
 * @param {?object} input.mapView the view's state
 * @param {function} input.closeMap
 * @param {?string} input.searchSeed Find's seed; null when closed
 * @param {function} input.setSearchSeed
 */
export default function useShellBackLayers({
  sheetCard, openSheetLayer, areaSheet, setAreaSheet, mapOpen, mapRoute, mapView, closeMap, searchSeed, setSearchSeed,
}) {
  // Back closes the Plan dialogs (back-closes-dialogs-plan.md, PR 2b). Each registers from the shell's DERIVED open
  // state, outside every `Suspense`, never from the lazy dialog's mount: a cold chunk neither delays the entry nor
  // turns a swap into a pop and a push, and a card that leaves `windowCards` on a data refresh unregisters (the engine
  // traverses). `onBack` is the close Escape runs. Always registered while open, never mirrored from `escapeEnabled` or
  // `stacked`: the store's order picks the top layer. An `openSheetLayer` swap A -> B keeps the same layer open, so it is
  // the same depth: no `go`, no extra push.
  useBackLayer({ open: sheetCard != null, onBack: () => openSheetLayer(null) });
  useBackLayer({ open: areaSheet != null, onBack: () => setAreaSheet(null) });
  // The map view is the BASE layer (one-screen-plan.md D3): it owns one history entry whose address is the layer's
  // url (`#map/<date>/<event>[/<id>]`, written by the engine, D4), and a sheet, Find or the List stacks over it. Back
  // closes the top layer first and the view last. A view opened from the page's own address is
  // activation-gated: the first gesture pushes its entry, until then Back is the browser's.
  const mapUrl = mapOpen ? formatMapRoute(mapRoute) : undefined;
  useBackLayer({
    open: mapOpen,
    mode: 'close',
    url: mapUrl,
    activationGated: mapView?.loadTime === true,
    onBack: () => closeMap(),
  });
  useBackLayer({ open: searchSeed != null, onBack: () => setSearchSeed(null) });
}
