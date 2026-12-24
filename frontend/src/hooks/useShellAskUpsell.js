import useAskUpsell from './useAskUpsell.js';
import { askEntryKindFor, isAskUpsellOpen } from '../utils/askEntry.js';

/**
 * Whether Ask's controls are blocked, and whether the "Pro" upsell is up, with its releases
 * (`shell-app-split-plan.md` F7; the releases themselves are `useAskUpsell`'s).
 *
 * @param {object} input the shell's own names
 * @param {string} input.availability the server's Ask availability
 * @param {boolean} input.askLocked
 * @param {?string} input.askEntry
 * @param {boolean} input.askDockEntry
 * @param {boolean} input.modalOpenOverLayer a modal layer of the shell is up
 * @param {boolean} [input.settingsOpen]
 * @param {boolean} [input.contentDisabled]
 * @param {?string} input.askUpsellFor the entry the upsell was asked from, or null
 * @param {function(?string): void} input.setAskUpsellFor
 * @param {{current: ?Element}} input.shellRef the shell root
 * @param {{current: ?Element}} input.askUpsellRootRef the popover's root
 * @param {{current: ?Element}} input.askTriggerRef the control it hangs from
 * @param {function} input.screenFocusNode where focus goes when that control has left
 * @returns {{askDialogOpen: boolean, askBlocked: boolean, askKeyRefused: boolean, askEntryKind: ?string,
 *   askUpsellOpen: boolean}}
 */
export default function useShellAskUpsell({
  availability, askLocked, askEntry, askDockEntry, modalOpenOverLayer, settingsOpen, contentDisabled, askUpsellFor,
  setAskUpsellFor, shellRef, askUpsellRootRef, askTriggerRef, screenFocusNode,
}) {
  const askDialogOpen = modalOpenOverLayer || settingsOpen;
  // Two questions the old `askDisabled` answered at once. `askBlocked` is whether the CONTROL is really
  // `disabled`: the backend is down, the content is disabled, or a shell dialog or settings stands. A locked
  // reader's trigger is a live door, so the lock is not in it (`down` and `locked` cannot both hold). The
  // `/` key is refused for the lock as well, BEFORE its `preventDefault` (`askKeyRefused`), so the key is
  // never live where the control beside it is not, and a LITE reader's `/` still reaches the browser.
  const askBlocked = availability === 'down' || Boolean(contentDisabled) || askDialogOpen;
  const askKeyRefused = askBlocked || askLocked;
  // The entry the upsell would hang from now, and whether it is open (`utils/askEntry.js` says when it is let go).
  const askEntryKind = askEntryKindFor(askEntry, askDockEntry);
  const askUpsellOpen = isAskUpsellOpen({
    askUpsellFor, askEntryKind, askLocked, askBlocked,
  });
  // The upsell's release, the two listeners that close it and its focus repair (shell-app-split-plan.md W9a).
  useAskUpsell({
    askUpsellFor, setAskUpsellFor, askUpsellOpen, askEntryKind, askLocked, askBlocked, askDialogOpen, shellRef,
    askUpsellRootRef, askTriggerRef, screenFocusNode,
  });
  return {
    askDialogOpen, askBlocked, askKeyRefused, askEntryKind, askUpsellOpen,
  };
}
