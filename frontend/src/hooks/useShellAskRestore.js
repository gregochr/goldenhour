import { useCallback } from 'react';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/** The upsell's controls and where focus goes when an Ask surface or a sheet closes. */
export default function useShellAskRestore(input) {
  const {
    askTriggerRef, view, layers, entry, shellRef, askSheetReturnRef, sheetFromFindRef, sheetTabReturnRef,
    areaFromFindRef,
  } = input;
  const { screenFocusNode } = view;
  const { setAskUpsellFor } = layers;
  const { askUpsellOpen, askEntryKind } = entry;
  /**
   * Where focus goes on close when the trigger cannot take it back (a tap never focused it, it was
   * unmounted by the press, or it is disabled): the trigger if it is still there, else the tab in
   * force — read from the DOM, since a ref only catches up in a passive effect and this
   * runs in the close's own cleanup, before it.
   */
  const askRestoreFallback = useCallback(() => {
    const trigger = askTriggerRef.current;
    if (trigger?.isConnected && !trigger.disabled) return trigger;
    return screenFocusNode();
  }, [screenFocusNode, askTriggerRef]);
  /**
   * Closes the Ask upsell. {@code restoreFocus} sends focus back to the trigger FIRST (the popover, or
   * the trigger itself, may be what held it and a focused node that unmounts takes focus to
   * {@code <body>}); the outside press and focus leaving pass false, because focus is already where the
   * reader put it.
   */
  const closeAskUpsell = ({ restoreFocus }) => {
    if (restoreFocus) askRestoreFallback()?.focus({ preventScroll: true });
    setAskUpsellFor(null);
  };
  /**
   * The locked entry's press. Closing always works; OPENING is refused over a dialog this shell does not
   * own (the same refusal the sheet and the dock make), and only the open is guarded, or the trigger could
   * not close a popover that a foreign dialog arrived over.
   */
  const toggleAskUpsell = () => {
    if (askUpsellOpen) {
      closeAskUpsell({ restoreFocus: true });
      return;
    }
    if (foreignDialogOpen(shellRef.current)) return;
    setAskUpsellFor(askEntryKind);
  };
  const isForeignDialogOpen = () => foreignDialogOpen(shellRef.current);
  /**
   * Escape while focus is on the TRIGGER with the upsell open (Shift+Tab from the heading lands there and
   * the popover stays open, so its own handler never sees the key). Stopped for the same reason as the
   * popover's: a `document`-level Escape listener elsewhere on the page (a `Modal`'s) must not take this Escape too.
   * Focus is already on the trigger, so it does not move.
   */
  const onAskTriggerKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    if (foreignDialogOpen(shellRef.current)) return;
    event.stopPropagation();
    event.preventDefault();
    closeAskUpsell({ restoreFocus: false });
  };
  /**
   * The location sheet's focus-return address when its opener cannot take focus back: the Ask trigger (or the
   * tab) for a sheet opened from Ask's sheet, whose own close leaves nothing holding focus; the tab in force for
   * an {@code inPlan} handoff, whose opener goes hidden with the Map pane; otherwise null, so
   * {@code useDialogFocus}'s own restore stands. Read at CLOSE time and reset when the sheet is gone.
   */
  const askSheetFallback = useCallback(
    () => {
      if (askSheetReturnRef.current) return askRestoreFallback();
      // A sheet a Find pick opened goes back to the Find button, the door the reader came through (Safari and
      // Firefox on macOS do not focus a button on a click, and a ⌘K open has no focused trigger at all).
      if (sheetFromFindRef.current) {
        const find = shellRef.current?.querySelector('[data-testid="window-first-search"]');
        if (find?.isConnected) return find;
      }
      return sheetTabReturnRef.current ? screenFocusNode() : null;
    },
    [askRestoreFallback, screenFocusNode, askSheetReturnRef, sheetFromFindRef, sheetTabReturnRef, shellRef],
  );
  /**
   * The area sheet's focus-return address: the Find button, the door a Find pick came through; otherwise null, so
   * {@code useDialogFocus}'s own restore stands. Read at CLOSE time.
   */
  const areaSheetFallback = () => {
    const find = shellRef.current?.querySelector('[data-testid="window-first-search"]');
    return areaFromFindRef.current && find?.isConnected ? find : null;
  };
  return {
    askRestoreFallback, onAskTriggerKeyDown, toggleAskUpsell, closeAskUpsell, isForeignDialogOpen, areaSheetFallback,
    askSheetFallback,
  };
}
