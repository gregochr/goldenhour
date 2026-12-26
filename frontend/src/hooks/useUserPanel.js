import { useCallback, useEffect, useRef, useState } from 'react';
import useHashSelection from './useHashSelection.js';
import usePanelEscape from './usePanelEscape.js';
import useSettledPress from './useSettledPress.js';

/** The Manage tab key; a selected reader adds `/{id}` ({@code #manage/users/12}). */
const TAB = 'users';

/**
 * Which panel the admin Users screen has open: a reader (mirrored in the hash) with its body's mode, or Add user.
 * It also closes the panel on Esc, drops an address that names nobody, and moves the selection after an account is
 * added or deleted.
 *
 * @param {object} args
 * @param {Array<object>} args.users the loaded list
 * @param {boolean} args.loading the first read is still out
 * @param {string} args.loadError the first read's failure, or an empty string
 * @param {() => Promise<void>} args.refreshUsers reads the list again
 * @param {(message: string) => void} args.onToast shows a one-line confirmation
 * @returns {object} the open reader and Add user state, the panel's ref, and the actions that move between them
 */
export default function useUserPanel({ users, loading, loadError, refreshUsers, onToast }) {
  const { selectedId, select, clear } = useHashSelection(TAB);
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState('view'); // the reader panel's body: view | picks | edit
  const panelRef = useRef(null);

  // A new selection (a click, Back, Forward, a pasted link) starts on the reader's own view, and leaves Add user.
  // Adjusting state while rendering, React's pattern for state derived from a changed value.
  const [seenSelection, setSeenSelection] = useState(selectedId);
  if (selectedId !== seenSelection) {
    setSeenSelection(selectedId);
    setMode('view');
    if (selectedId != null) setAdding(false);
  }

  const selectedUser = users.find((u) => u.id === selectedId) ?? null;
  const panelOpen = adding || selectedUser != null;

  // A hash naming nobody (a pasted unknown id, the reader just deleted) leaves the bare tab address, replacing the
  // entry so Back does not land on a dead one.
  useEffect(() => {
    if (!loading && !loadError && selectedId != null && selectedUser == null) clear({ replace: true });
  }, [loading, loadError, selectedId, selectedUser, clear]);

  // Each press below changes the panel and the address together, so after a closing dialog both wait.
  const press = useSettledPress();

  const closePanel = useCallback(() => press(() => {
    setAdding(false);
    setMode('view');
    clear();
  }), [clear, press]);

  // Esc steps back from Change picks or Edit account to the reader first, then closes the panel. The hook leaves it
  // alone when a dialog is open, when focus is in a text field (the search box, the Add user fields) and when the
  // Operations pane is hidden.
  usePanelEscape({
    active: panelOpen,
    panelRef,
    onEscape: !adding && mode !== 'view' ? () => setMode('view') : closePanel,
  });

  function selectUser(user) {
    press(() => {
      setAdding(false);
      setMode('view');
      select(user.id);
    });
  }

  function startAdd() {
    press(() => {
      setAdding(true);
      clear();
    });
  }

  async function handleCreated(created) {
    // The list is read before the new account is selected: an id the list does not hold yet would be dropped.
    await refreshUsers();
    press(() => {
      setAdding(false);
      if (created?.id != null) select(created.id);
    });
    onToast(`Added ${created?.username ?? 'the user'}.`);
  }

  async function handleDeleted() {
    closePanel();
    await refreshUsers();
  }

  return {
    selectedUser, panelOpen, adding, mode, setMode, panelRef,
    closePanel, selectUser, startAdd, handleCreated, handleDeleted,
  };
}
