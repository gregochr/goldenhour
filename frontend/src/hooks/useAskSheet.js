import { useState } from 'react';
import { startAskTypeahead } from '../utils/askTypeahead.js';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/**
 * Ask PhotoCast's sheet behaviour (shell-app-split-plan.md W9b): the render-phase releases, whether the lazy sheet has
 * been asked for, and the handlers that open and close it. The open state itself stays in the shell, because
 * {@code closeShellLayers} clears it, so the hook takes the value and the setter. The Back layer and the sheet's JSX
 * stay in the shell too.
 *
 * @param {object} options
 * @param {boolean} options.askSheetOpen whether the reader has it open (the intent)
 * @param {function} options.setAskSheetOpen its state setter
 * @param {?string} options.askEntry the entry the sheet hangs from now, or null
 * @param {boolean} options.askLocked a LITE reader, who gets the upsell and never the sheet
 * @param {{current: ?Element}} options.shellRef the shell's root
 * @returns {{askSheetShown: boolean, askSheetLoaded: boolean, openAskSheet: function(), closeAskSheet: function()}}
 */
export default function useAskSheet({
  askSheetOpen, setAskSheetOpen, askEntry, askLocked, shellRef,
}) {
  /** Whether the sheet has been opened since its entry last appeared: gates mounting the lazy chunk. */
  const [askSheetLoaded, setAskSheetLoaded] = useState(false);
  // ⚠️ `askSheetOpen` would otherwise be held while NOTHING draws the sheet — the window crossing 1024px, a
  // phone Map, Ask switched off — and bring the sheet back by itself the next time an entry exists (an
  // iPad turned landscape and back reopened it, unasked, focus and all). So it is let go the render
  // the entry goes: during render and with the shell's own setter, the shape the shell's settings edge
  // uses, so no commit holds both states. The conversation is untouched.
  if (askSheetOpen && askEntry === null) setAskSheetOpen(false);
  const askSheetShown = askSheetOpen && askEntry !== null;
  // Latched the render the sheet first shows (the same during-render shape as the two lines above), so
  // the lazy sheet stays mounted once fetched and a close is not an unmount.
  if (askSheetShown && !askSheetLoaded) setAskSheetLoaded(true);
  if (askEntry === null && askSheetLoaded) setAskSheetLoaded(false);
  /**
   * Opens the sheet. The entry is {@code disabled} (a real attribute, so no press reaches this) while
   * one of the shell's dialogs or settings stands; what that flag cannot see is a dialog the shell
   * does not own (the settings dialog, the postcode prompt) — so it is found the way {@code /} finds it (any
   * {@code role="dialog"} outside the shell root), at press time, and refused with nothing taken down.
   */
  const openAskSheet = () => {
    if (askLocked) return;
    if (foreignDialogOpen(shellRef.current)) return;
    // Keys typed before the lazy sheet focuses its field are kept (utils/askTypeahead.js).
    if (!askSheetOpen) startAskTypeahead();
    setAskSheetOpen(true);
  };
  /**
   * The ✕, the scrim and Escape: CLOSE, and keep the conversation (plan §2.6, §2.8 — the answer
   * survives a close, and a Plan-card highlight is "applied when the sheet closes"). Ending it is the
   * sheet's own "New conversation" control. A scrim is a full-viewport target and Escape is global; either
   * discarding an answer the reader was charged a question for would be a trap.
   */
  const closeAskSheet = () => setAskSheetOpen(false);
  return {
    askSheetShown, askSheetLoaded, openAskSheet, closeAskSheet,
  };
}
