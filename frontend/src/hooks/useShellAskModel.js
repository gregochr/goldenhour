import useShellAskEntry from './useShellAskEntry.js';
import useBackLayer from './useBackLayer.js';
import useShellMapList from './useShellMapList.js';
import useShellAskPicks from './useShellAskPicks.jsx';
import useShellAskRestore from './useShellAskRestore.js';
import useShellAskOpenInPlan from './useShellAskOpenInPlan.js';
import useShellSheetReturn from './useShellSheetReturn.js';
import useShellAskDockControls from './useShellAskDockControls.js';

/** Third slice: Ask. */
export default function useShellAskModel(input) {
  const { sheets, screen, p } = input;
  const {
    sheetCard, doors, askSheetReturnRef, sheetFromFindRef, sheetTabReturnRef, areaFromFindRef, askOpenerRef,
  } = sheets;
  const {
    sheetSpot, areaSheet, searchSeed, guideModal, ask, askSurface, operationsShown, view, layers, shellRef, guide,
    askUpsellRootRef, askTriggerRef, data, askDockInputRef,
  } = screen;

  /**
   * Whether a sheet layer (the Map's spot list, a four-day sheet or the area sheet) is up — the whole of the Escape order.
   *
   * <p>{@code Modal} installs one document-level Escape listener per instance, so two open dialogs
   * both close on a single press. The remedy is not a shared stack but a guard per layer: whichever
   * layer is not on top declines the key, so Escape takes exactly one layer per press (plan-matrix §6 M2.5).
   *
   * <p>⚠️ <b>The stack is TWO deep, never the bundle README's three.</b> Search over a sheet is refused: every route
   * into search is refused while this flag stands (plan-matrix §4 A22), so a sheet and search are alternatives, and each
   * {@code escapeEnabled} prop below is written for whichever one is up. (The window popup this order was written
   * around was deleted in glance-to-map-plan.md G2b; the area sheet under a place sheet is the stack that remains.)
   */
  const stackedOverLayer = sheetCard != null || sheetSpot != null || areaSheet != null;
  /**
   * The same question with search and the guide folded in: whether any modal layer of the shell is up, which is what
   * disables Ask's entry points while one stands.
   */
  const modalOpenOverLayer = stackedOverLayer || searchSeed != null || guideModal;
  const entry = useShellAskEntry({
    ask, askSurface, operationsShown, view, layers, shellRef, guide, modalOpenOverLayer, p, askUpsellRootRef,
    askTriggerRef,
  });
  const { askSheetShown, closeAskSheet, askPlaceSlot, askDockEntry, askKeyRefused, askEntry, dockedRow } = entry;
  // Back closes the sheet like the ✕ (the conversation is kept). Registered here, from the open INTENT and outside
  // the lazy `Suspense`, so a cold chunk neither delays the entry nor turns a swap into a pop and a push.
  useBackLayer({ open: askSheetShown, onBack: closeAskSheet });
  const { mapListDoor } = useShellMapList({ entry, stackedOverLayer, layers, guideModal, p, shellRef, data });
  const { askPickActions } = useShellAskPicks({ ask, view, entry, doors, p });
  const restore = useShellAskRestore({
    askTriggerRef, view, layers, entry, shellRef, askSheetReturnRef, sheetFromFindRef, sheetTabReturnRef,
    areaFromFindRef,
  });
  const { askOpenInPlan } = useShellAskOpenInPlan({ entry, shellRef, askOpenerRef, askSheetReturnRef, view, doors, layers });
  useShellSheetReturn({
    layers, areaFromFindRef, askSheetReturnRef, sheetTabReturnRef, sheetFromFindRef, askOpenerRef, view,
  });
  const controls = useShellAskDockControls({
    layers, p, restore, askOpenInPlan, ask, operationsShown, view, entry, shellRef, guide, askDockInputRef,
  });
  const { openAskDock } = controls;
  return {
    askSheetShown, stackedOverLayer, askDockEntry, askKeyRefused, openAskDock, entry, restore, askPickActions,
    controls, askPlaceSlot, dockedRow, askEntry, mapListDoor,
  };
}
