import { useCallback } from 'react';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/**
 * Where `WindowFirstShell`'s Ask surfaces give focus back, and the controls of the locked reader's upsell
 * (`shell-app-split-plan.md` F5).
 *
 * @param {object} input
 * @param {{current: ?HTMLElement}} input.askTriggerRef the Ask bar or field on screen
 * @param {function} input.screenFocusNode the screen's focus target
 * @param {function} input.setAskUpsellFor
 * @param {boolean} input.askUpsellOpen
 * @param {?string} input.askEntryKind the entry an upsell would hang from now
 * @param {{current: ?HTMLElement}} input.shellRef
 * @returns {{askRestoreFallback: function, closeAskUpsell: function, toggleAskUpsell: function,
 *   isForeignDialogOpen: function, onAskTriggerKeyDown: function}} {@code askRestoreFallback} is stable while
 *   {@code screenFocusNode} is
 */
export default function useShellAskRestore({
  askTriggerRef, screenFocusNode, setAskUpsellFor, askUpsellOpen, askEntryKind, shellRef,
}) {
  /**
   * Where focus goes on close when the trigger cannot take it back (a tap never focused it, it was
   * unmounted by the press, or it is disabled): the trigger if it is still there, else the tab in
   * force — read from the DOM, since a ref only catches up in a passive effect and this
   * runs in the close's own cleanup, before it.
   * The docked column takes it too, for when it can no longer hold focus itself (never its question field).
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
  return {
    askRestoreFallback, closeAskUpsell, toggleAskUpsell, isForeignDialogOpen, onAskTriggerKeyDown,
  };
}
