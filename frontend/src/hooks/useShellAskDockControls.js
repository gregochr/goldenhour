import { useCallback, useMemo } from 'react';
import { startAskTypeahead } from '../utils/askTypeahead.js';
import { askHighlightOf } from '../utils/shellDerivations.js';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/**
 * Ask's highlight on the Plan cards, and the dock's open and close, for `WindowFirstShell`
 * (`shell-app-split-plan.md` F5).
 *
 * @param {object} input
 * @param {object} input.ask the conversation
 * @param {boolean} input.operationsShown
 * @param {boolean} input.mapOpen
 * @param {boolean} input.askSheetShown
 * @param {boolean} input.askLocked
 * @param {{current: ?HTMLElement}} input.shellRef
 * @param {boolean} input.guideDockShown
 * @param {object} input.guide
 * @param {boolean} input.askDockShown
 * @param {object} input.askPlaceSlot
 * @param {{current: ?HTMLElement}} input.askDockInputRef
 * @param {function} input.setAskDockOpen {@code useAskDock}'s state setter
 * @param {function} input.askRestoreFallback
 * @returns {{askHighlight: object, openAskDock: function, closeAskDock: function}}
 */
export default function useShellAskDockControls({
  ask, operationsShown, mapOpen, askSheetShown, askLocked, shellRef, guideDockShown, guide, askDockShown,
  askPlaceSlot, askDockInputRef, setAskDockOpen, askRestoreFallback,
}) {
  /**
   * The Plan card the selected pick lands on, for the matrix's highlight (F5, plan §2.8): a map of
   * {@code date:targetType} to the pick's rank, empty unless it can be SEEN — the Plan tab is the one in
   * force and Ask's SHEET is not covering it (on a phone or tablet the sheet is a modal over the pane, and
   * the highlight, and the scroll it brings, are "applied when the sheet closes"). The pick the plan view is
   * about IS the selected one ({@code openPlan} selects it, and choosing another leaves the plan).
   * Filter/map/select over the conversation's own joined card.
   */
  const askActiveRank = ask.selectedPick;
  const askAvailable = ask.availability === 'on' || ask.availability === 'down';
  const askHighlight = useMemo(() => askHighlightOf({
    askAvailable, operationsShown, mapOpen, askSheetShown, askActiveRank, pickCards: ask.pickCards,
  }), [askAvailable, operationsShown, mapOpen, askSheetShown, askActiveRank, ask.pickCards]);
  /**
   * Where the dock's focus goes if the dock stops being somewhere focus can be while it holds it
   * (it turns {@code inert} under a dialog or a dead backend, or is released because the window
   * narrowed past 1024px): the tab in force. Never the field, which is disabled in the first case
   * and about to be replaced by another in the second. See {@code AskDock}'s {@code useKeepFocusAlive}.
   */
  /**
   * The field's press from 1024px, and the whole of what {@code /} does once it is past its
   * refusals: open the dock, or — when it is already open — put the cursor back in its question field
   * (the field is "on" and a second press must not close what the reader just asked for). Refused
   * over a dialog this shell does not own, exactly as {@code openAskSheet} is; the field is
   * {@code disabled} while one of its own stands. Opening focuses the field from the dock's own mount.
   */
  const openAskDock = useCallback(() => {
    if (askLocked) return;
    if (foreignDialogOpen(shellRef.current)) return;
    // The docked guide holds the dock's slot: opening the dock ends it (focus is not sent back to the
    // guide's door, since the reader is going to the dock's field).
    if (guideDockShown) {
      guide.closeGuide({ restoreFocus: false });
      startAskTypeahead();
      setAskDockOpen(true);
      return;
    }
    if (askDockShown) {
      // A place panel stacked over the dock (the Map's K5) goes back to Ask first, synchronously, so the field under
      // it is no longer inert when it is focused. Registered only while one is stacked on the map: never over Plan.
      askPlaceSlot.backRef.current?.();
      askDockInputRef.current?.focus({ preventScroll: true });
    } else {
      // Keys typed before the lazy dock focuses its field are kept (utils/askTypeahead.js).
      startAskTypeahead();
      setAskDockOpen(true);
    }
  }, [askDockShown, askLocked, guideDockShown, guide, askPlaceSlot.backRef, shellRef, askDockInputRef, setAskDockOpen]);
  /**
   * The ✕ and Escape inside the dock: CLOSE, keep the conversation, and put focus on the field.
   *
   * <p>Focus moves BEFORE the state changes. The ✕ — or whatever inside the dock held focus — goes with
   * the dock, and a focused node that unmounts takes focus to {@code <body>} with it, after which no
   * Escape rule that runs "while focus is inside a surface" is ever reached again (the defect the Map
   * tab's panels had five times). {@code askRestoreFallback} is the sheet's own answer to a field that
   * cannot take it: the tab in force.
   */
  const closeAskDock = () => {
    askRestoreFallback()?.focus({ preventScroll: true });
    setAskDockOpen(false);
  };
  return { askHighlight, openAskDock, closeAskDock };
}
