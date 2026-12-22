import { useEffect } from 'react';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/**
 * {@code /} moves to Ask — at 1024px and up, on Plan, Coming up and the Map (plan §6 Q1, decided).
 * It opens the dock when it is closed and puts the cursor in its question field when it is open.
 * It used to open Plan search; search is now reached through the masthead's ⌕ and the origin button
 * ONLY, and below 1024px {@code /} does nothing (the sheet is the surface there, and it has no key).
 *
 * <p>Guarded the way the search shortcut was, because the reasons did not change: a bare global
 * {@code /} listener is a well-known way to make a page hostile. It is ignored while the reader is in
 * a field (input, textarea, select, or anything {@code contenteditable} — the settings modal is a
 * sibling in {@code AppOverlays}); when a modifier is held, so browser and OS shortcuts are untouched (Shift
 * is NOT refused: on a German layout {@code /} is Shift+7); and while anything is over the shell —
 * any of its own dialogs, the sheets included, search, settings, a dialog this shell does not
 * own, or a dead backend. {@code askKeyRefused} is every one of the shell's own PLUS the lock (a LITE reader's
 * field is a live door to the upsell, and the key must not open a sales popover or swallow the browser's
 * quick-find), and it contains the flag that disables the field ({@code askBlocked}), so the key can never
 * be live where the control beside it is not.
 *
 * <p>⚠️ <b>A sheet refuses it.</b> Search is anchored to the masthead, a surface a sheet is drawn over, and the dock
 * is a column beside the page that a sheet's scrim covers. Opening it under an {@code aria-modal}
 * dialog would put a live control where the sheet says nothing is, so the sheet stays.
 *
 * @param {object} options
 * @param {?string} options.askDockEntry the entry the dock hangs from, or null (no listener at all)
 * @param {boolean} options.askKeyRefused the shell is covered, blocked or locked
 * @param {{current: ?Element}} options.shellRef the shell's root
 * @param {function()} options.openAskDock what the field's press does
 */
export default function useAskSlashKey({
  askDockEntry, askKeyRefused, shellRef, openAskDock,
}) {
  useEffect(() => {
    if (!askDockEntry) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (askKeyRefused) return;
      // ⚠️ A dialog this shell does not own still refuses, which is a DIFFERENT question from the flag
      // above: `UserSettingsModal` and the postcode prompt are siblings of the shell (`AppOverlays`), invisible to
      // its state. Containment answers it — see `foreignDialogOpen`.
      if (foreignDialogOpen(shellRef.current)) return;
      const el = event.target;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      event.preventDefault();
      // Past every refusal, `/` means exactly what the field's press means.
      openAskDock();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
    // `shellRef` is the shell's own ref, stable for its life, which the lint cannot see.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askDockEntry, askKeyRefused, openAskDock]);
}
