import { useCallback, useMemo, useRef } from 'react';
import useMapListDoorRef from './useMapListDoorRef.js';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/** The card a request brings with it (a night's, which the briefing serves no window card for), if it is its own. */
const ownCard = (request) => (request.card?.key === request.key ? { card: request.card } : {});

/**
 * `WindowFirstShell`'s List door for the Map (`shell-app-split-plan.md` F5): the value its `MapListContext` carries.
 *
 * @param {object} input
 * @param {boolean} input.askSheetShown
 * @param {boolean} input.stackedOverLayer whether a sheet layer is up
 * @param {?string} input.searchSeed Find's seed; null when closed
 * @param {boolean} input.guideModal
 * @param {boolean} input.settingsOpen
 * @param {{current: ?HTMLElement}} input.shellRef the shell's root, for dialogs it does not own
 * @param {object[]} input.windowCards
 * @param {function} input.openSheetLayer
 * @param {function} input.refreshSheetCard hands an open night list its card again
 * @returns {{mapListDoor: {openList: function, refreshCard: function}}} a stable door
 */
export default function useShellMapList({
  askSheetShown, stackedOverLayer, searchSeed, guideModal, settingsOpen, shellRef, windowCards, openSheetLayer, refreshSheetCard,
}) {
  /**
   * The Map's List door (glance-to-map-plan.md G1): opens the ranked spot list over the Map for the window the Map has
   * selected, as the shell's own dialog ({@code sheetKey}), so it is a layer OUTSIDE {@code .wf-map-tab} and every Map
   * Escape and outside-press rule stands down for it through {@code foreignModalOver}.
   *
   * <p>Refused (returns false, nothing taken down) while any other layer stands: Ask's sheet, search, the guide, a
   * sheet layer, settings, or any dialog this shell does not own. That keeps the screen to two dialogs, held in the one
   * place that can see every layer (it does not read {@code MAX_LAYER_DEPTH}), and it is the same refusal the other
   * way: with the list open, {@code askDialogOpen} counts it, so Ask's entry is disabled. A plain function behind a
   * ref so the door handed to the Map is stable (the pane is {@code React.memo}'d) yet always reads this render.
   */
  const openMapListRef = useRef(null);
  const tryOpenMapList = (request) => {
    if (askSheetShown || stackedOverLayer || searchSeed != null || guideModal || settingsOpen
      || foreignDialogOpen(shellRef.current)) return false;
    if (!request?.key || !(request.spotKeys instanceof Set)) return false;
    const own = ownCard(request);
    if (!own.card && !windowCards.some((c) => c.key === request.key)) return false;
    openSheetLayer({
      sheetKey: request.key,
      sheetScope: {
        ...own,
        spotKeys: request.spotKeys,
        floorId: request.floorId,
        ratedOnly: Boolean(request.ratedOnly),
        ruledOutKeys: request.ruledOutKeys instanceof Set ? request.ruledOutKeys : null,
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
  const mapListDoor = useMemo(
    () => ({ openList: openMapList, refreshCard: refreshSheetCard }), [openMapList, refreshSheetCard],
  );
  return { mapListDoor };
}
