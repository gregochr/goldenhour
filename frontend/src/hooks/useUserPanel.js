import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import useHashSelection from './useHashSelection.js';
import usePanelEscape from './usePanelEscape.js';
import useSettledPress from './useSettledPress.js';
import { PANEL_TITLE_ATTR } from '../components/data/DataSplitLayout.jsx';

/** The Manage tab key; a selected reader adds `/{id}` ({@code #manage/users/12}). */
const TAB = 'users';

/** What the screen shows once it has gone: no panel, so a late answer moves nothing. */
const GONE = { adding: false, selectedId: null, visit: -1 };

/**
 * Which panel the admin Users screen has open: a reader (mirrored in the hash) with its body's mode, or Add user.
 * It also closes the panel on Esc, drops an address that names nobody, and moves the selection after an account is
 * added or deleted.
 *
 * <p>A write can answer after the admin has moved on, so its answer changes only the panel it was sent from.
 *
 * @param {object} args
 * @param {Array<object>} args.users the loaded list
 * @param {boolean} args.loading the first read is still out
 * @param {string} args.loadError the first read's failure, or an empty string
 * @param {() => Promise<void>} args.refreshUsers reads the list again
 * @param {(message: string) => void} args.onToast shows a one-line confirmation
 * @param {() => void} args.onStaleSave told of a save answered after its panel had changed
 * @returns {object} the open reader and Add user state, the panel's ref, and the actions that move between them
 */
export default function useUserPanel({ users, loading, loadError, refreshUsers, onToast, onStaleSave }) {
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

  // Counts each change of what the panel holds (Add user, a reader, the reader's mode), so that the same reader
  // reopened is told apart from the panel a write was sent from.
  const panelKey = `${adding}|${selectedId}|${mode}`;
  const [visit, setVisit] = useState({ key: panelKey, number: 0 });
  if (visit.key !== panelKey) setVisit({ key: panelKey, number: visit.number + 1 });

  // The panel as it is now, for an answer whose own render is long past.
  const now = useRef(GONE);
  useLayoutEffect(() => {
    now.current = { adding, selectedId, visit: visit.number };
    return () => { now.current = GONE; };
  });

  const selectedUser = users.find((u) => u.id === selectedId) ?? null;
  const panelOpen = adding || selectedUser != null;

  // A hash naming nobody (a pasted unknown id, the reader just deleted) leaves the bare tab address, replacing the
  // entry so Back does not land on a dead one.
  useEffect(() => {
    if (!loading && !loadError && selectedId != null && selectedUser == null) clear({ replace: true });
  }, [loading, loadError, selectedId, selectedUser, clear]);

  // Each press below changes the panel and the address together, so after a closing dialog both wait.
  const press = useSettledPress();

  const closePanel = useCallback((how) => press(() => {
    setAdding(false);
    setMode('view');
    clear();
  }, how), [clear, press]);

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
    // Only the Add form that sent it gives way to the new account, and never over a press that is waiting.
    press(() => {
      if (!now.current.adding || now.current.visit !== visit.number) return;
      setAdding(false);
      if (created?.id != null) select(created.id);
    }, { yielding: true });
    onToast(`Added ${created?.username ?? 'the user'}.`);
  }

  /** Back to the reader's view after a save, unless the panel has changed since the save was sent. */
  function handleSaveDone() {
    if (now.current.visit === visit.number) setMode('view');
    else onStaleSave();
  }

  async function handleDeleted(id) {
    // The list is read first, so that the deleted row has gone and focus lands on the search box.
    await refreshUsers();
    if (now.current.selectedId === id) closePanel({ yielding: true });
  }

  /** The open panel's title, where focus goes when a dialog's opener cannot take it back. */
  const panelTitle = useCallback(() => panelRef.current?.querySelector(`[${PANEL_TITLE_ATTR}]`), []);

  return {
    selectedUser, panelOpen, adding, mode, setMode, panelRef,
    closePanel, selectUser, startAdd, handleCreated, handleSaveDone, handleDeleted, panelTitle,
  };
}
