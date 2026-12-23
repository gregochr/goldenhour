import { ASK_SHEET_LABEL } from '../components/ask/askIds.js';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';
import { warmStackedChunks } from '../components/shell/shellChunks.js';

/** A pick's "Open in Plan". */
export default function useShellAskOpenInPlan(input) {
  const { entry, shellRef, askOpenerRef, askSheetReturnRef, view, doors, layers } = input;
  const { askSheetShown, askDockShown } = entry;
  const { mapOpen } = view;
  const { closeMap } = doors;
  const { closeShellLayers, setSheetSpot, setSheetWindowKey } = layers;
  /**
   * "Open in Plan ›" on a pick's "Plan this" view (F5, plan §2.8): the Plan tab, the pick's own location
   * sheet, opened AT the pick's window.
   *
   * <p><b>The two-deep rule, route by route.</b> {@link closeShellLayers} is the one list that takes
   * every dialog this shell owns down, and it is where the ASK SHEET goes (it sets {@code askSheetOpen} false),
   * so the location sheet is the single modal on the tablet and the phone. The DOCK is not a layer and is
   * not on that list: it stays open beside the plan the reader asked to see, and turns {@code inert}
   * for as long as the sheet is up ({@code askDialogOpen} reads {@code sheetSpot} through
   * {@code stackedOverLayer}). A dialog this shell does not own (settings, the postcode prompt) refuses the press, as
   * {@code openAskSheet} does — a second {@code aria-modal} over it is the thing the rule is for.
   *
   * <p>The sheet is the Plan tab's own, with the window `useLocationSheetHandoff` gives the map's callout:
   * {@code sheetWindowKey} is {@code date:targetType}, so it opens on the pick's window rather than on its
   * own best. {@link closeShellLayers} clears {@code sheetSpot}, and the setter after it wins only because both
   * are in ONE batch — the reason that effect's own note records, and why this is a handler and not
   * an effect.
   *
   * <p><b>Focus, out.</b> From the dock the pressed button stays on screen but goes {@code inert}, and
   * {@code AskDock}'s own rescue hands focus to the tab in force in that commit — which is where the
   * sheet's restore sends it on close. The reader pressed a control in the dock, so when the sheet has
   * gone and focus was left on the tab (or nowhere) it is returned to that control. On the sheet
   * surfaces the pressed control went with the Ask sheet and its own restore has already done its work.
   */
  const askOpenInPlan = (card, pressed = null) => {
    // Ask's own sheet is a dialog outside this root, and this very press closes it: it is not a second
    // modal to refuse for. Every other dialog this shell does not own still is.
    const closesWithThisPress = (node) => askSheetShown && node.getAttribute('aria-label') === ASK_SHEET_LABEL;
    if (foreignDialogOpen(shellRef.current, closesWithThisPress)) return;
    // The control that was pressed — passed by the view, because Safari and Firefox on macOS do not focus a
    // button on a mouse press, so `activeElement` would be <body> there and there would be nothing to return to.
    const opener = pressed instanceof HTMLElement ? pressed : document.activeElement;
    askOpenerRef.current = askDockShown && opener instanceof HTMLElement ? { node: opener, overView: false } : null;
    askSheetReturnRef.current = askSheetShown;
    warmStackedChunks();
    // The sheet opens on the screen: the view (if it was open) goes, and focus returns to the screen on close.
    if (mapOpen) closeMap({ restoreFocus: false });
    closeShellLayers();
    setSheetSpot({
      id: card.locationId ?? null,
      name: card.name,
      regionName: card.regionName ?? null,
    });
    setSheetWindowKey(card.windowKey);
  };
  return { askOpenInPlan };
}
