import { useRef, useCallback, useMemo } from 'react';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';
import useMapListDoorRef from './useMapListDoorRef.js';

/** The Map's spot-list door. */
export default function useShellMapList(input) {
  const { entry, stackedOverLayer, layers, guideModal, p, shellRef, data } = input;
  const { askSheetShown } = entry;
  const { searchSeed, openSheetLayer } = layers;
  const { settingsOpen } = p;
  const { windowCards } = data;
  /**
   * The Map's List door (glance-to-map-plan.md G1): opens the ranked spot list over the Map for the window the Map has
   * selected, as the shell's own dialog ({@code sheetKey}), so it is a layer OUTSIDE {@code .wf-map-tab} and every Map
   * Escape and outside-press rule stands down for it through {@code foreignModalOver}.
   *
   * <p>Refused (returns false, nothing taken down) while any other layer stands: Ask's sheet, search, the guide, a
   * sheet layer, settings, or any dialog this shell does not own. That is the depth cap
   * ({@code MAX_LAYER_DEPTH}) held in the one place that can see every layer, and it is the same refusal the other
   * way: with the list open, {@code askDialogOpen} counts it, so Ask's entry is disabled. A plain function behind a
   * ref so the door handed to the Map is stable (the pane is {@code React.memo}'d) yet always reads this render.
   */
  const openMapListRef = useRef(null);
  const tryOpenMapList = (request) => {
    if (askSheetShown || stackedOverLayer || searchSeed != null || guideModal || settingsOpen
      || foreignDialogOpen(shellRef.current)) return false;
    if (!request?.key || !(request.spotKeys instanceof Set)) return false;
    if (!windowCards.some((card) => card.key === request.key)) return false;
    openSheetLayer({
      sheetKey: request.key,
      sheetScope: {
        spotKeys: request.spotKeys,
        floorId: request.floorId,
        tierId: request.tierId,
        onPick: request.onPick ?? null,
        // The places inside the warning the Map has picked out, or null (weather-warnings-plan.md section 16.6).
        warnIds: request.warnIds instanceof Set ? request.warnIds : null,
      },
    });
    return true;
  };
  useMapListDoorRef(openMapListRef, tryOpenMapList);
  const openMapList = useCallback((request) => openMapListRef.current(request), []);
  const mapListDoor = useMemo(() => ({ openList: openMapList }), [openMapList]);
  return { mapListDoor };
}
