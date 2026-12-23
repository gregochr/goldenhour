import useBackLayer from './useBackLayer.js';
import { formatMapRoute } from '../utils/mapRoute.js';

/** The shell's Back layers, at their slot and in their order. */
export default function useShellBackLayers(input) {
  const { sheetCard, layers, view, doors } = input;
  const { openSheetLayer, sheetSpot, areaSheet, setAreaSheet, searchSeed, setSearchSeed } = layers;
  const { mapOpen, mapRoute, mapView } = view;
  const { closeMap } = doors;
  // Back closes the Plan dialogs (back-closes-dialogs-plan.md, PR 2b). Each registers from the shell's DERIVED open
  // state, outside every `Suspense`, never from the lazy dialog's mount: a cold chunk neither delays the entry nor
  // turns a swap into a pop and a push, and a card that leaves `windowCards` on a data refresh unregisters (the engine
  // traverses). `onBack` is the close Escape runs. Always registered while open, never mirrored from `escapeEnabled` or
  // `stacked`: the store's order picks the top layer. An `openSheetLayer` swap A -> B keeps the same layer open, so it is
  // the same depth: no `go`, no extra push.
  useBackLayer({ open: sheetCard != null, onBack: () => openSheetLayer(null) });
  useBackLayer({ open: sheetSpot != null, onBack: () => openSheetLayer(null) });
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
