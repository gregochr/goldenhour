import { useEffect, useRef, useState } from 'react';
import { getSubRegions } from '../api/subRegionApi.js';
import { pickerApplies } from '../utils/subRegionCopy.js';
import { pendingSave } from '../utils/subRegionSave.js';
import { ukDateStr } from '../utils/mapDates.js';

/** How long a new window waits for an earlier window's save before it reads anyway. */
const SAVE_WAIT_MS = 5000;

/** The area ids the server says are held. */
function heldIds(answer) {
  return answer.picks.map((p) => p.areaId);
}

/**
 * The server's state, marked with the UK day it was asked for: its "if saved today" dates are that day's. Null
 * for an answer with no picks in it.
 */
async function readState() {
  const readOn = ukDateStr();
  const answer = await getSubRegions();
  return answer?.picks ? { ...answer, readOn } : null;
}

/**
 * The section's one read on mount (not for an Admin, who has no section). A save still out from an earlier window
 * is waited for, up to {@link SAVE_WAIT_MS}; when it answers the state is read again. A later answer never
 * gives way to an earlier one, nor to a state taken since it was asked for ({@code acceptedRef} moved), and a
 * draft the reader has changed is left alone.
 */
function useReadOnMount({ userRole, setState, setDraft, editedRef, acceptedRef }) {
  useEffect(() => {
    if (userRole === 'ADMIN') return undefined;
    let cancelled = false;
    let asked = 0;
    let applied = 0;
    const load = async () => {
      const mine = ++asked;
      const acceptedBefore = acceptedRef.current;
      const answer = await readState();
      if (cancelled || mine < applied || acceptedRef.current !== acceptedBefore || !answer) return;
      applied = mine;
      setState(answer);
      if (!editedRef.current) setDraft(answer.status === 'FIRST_CHOICE' ? answer.suggested : heldIds(answer));
    };
    const show = () => load().catch(() => {});
    const saving = pendingSave();
    let timer = null;
    if (saving !== null) {
      timer = setTimeout(show, SAVE_WAIT_MS);
      void saving.then(() => {
        clearTimeout(timer);
        if (!cancelled) void show();
      });
    } else {
      void show();
    }
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userRole, setState, setDraft, editedRef, acceptedRef]);
}

/**
 * The Settings section's copy of the server's state, the reader's draft and whether the picker is open.
 * One draft serves every surface (inline, sheet, confirmation). It reads once on mount ({@code useReadOnMount}),
 * and when the section was asked for ({@code autoOpen}) it opens the picker and
 * scrolls the section up once the state has loaded.
 *
 * @param {object} options
 * @param {string} [options.userRole] the reader's role
 * @param {boolean} options.autoOpen the dialog was opened for this section
 */
export function useSubRegionState({ userRole, autoOpen }) {
  const [state, setState] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState([]);
  const [error, setError] = useState('');
  const sectionRef = useRef(null);
  const returnFocusRef = useRef(false);
  // The reader has changed the draft since it was last set from the server.
  const editedRef = useRef(false);
  // Counts the states taken by `accept`: a mount read asked for before the latest one is stale.
  const acceptedRef = useRef(0);

  useReadOnMount({ userRole, setState, setDraft, editedRef, acceptedRef });

  const applies = pickerApplies(state);

  /** The reader's own change to the draft. */
  function editDraft(ids) {
    editedRef.current = true;
    setDraft(ids);
  }

  function openPicker() {
    setDraft(heldIds(state));
    setError('');
    setExpanded(true);
  }

  // Opened for this section: once the state has loaded, bring the section into view and open the picker (adjusted
  // during render, once, so closing the picker is never undone). A first choice has its picker open already, and a
  // reader who does not pick has none to open.
  const [autoOpened, setAutoOpened] = useState(false);
  if (autoOpen && !autoOpened && state) {
    setAutoOpened(true);
    if (applies && state.status !== 'FIRST_CHOICE') openPicker();
  }
  useEffect(() => {
    if (autoOpened) sectionRef.current?.scrollIntoView?.({ block: 'start' });
  }, [autoOpened]);

  /** Closes the picker (inline, or the phone sheet) and asks for focus to go back to the button that opened it. */
  function collapse() {
    returnFocusRef.current = true;
    setExpanded(false);
  }

  /** Closes the picker and drops the edit. */
  function discardPicker() {
    editedRef.current = false;
    setDraft(heldIds(state));
    setError('');
    collapse();
  }

  /**
   * Takes a state the server sent. The draft is set to what it holds, unless {@code keepDraft}: then the
   * reader's edit stands over the fresh state.
   */
  function accept(answer, { keepDraft = false } = {}) {
    acceptedRef.current += 1;
    setState({ readOn: ukDateStr(), ...answer });
    if (keepDraft) return;
    editedRef.current = false;
    setDraft(heldIds(answer));
  }

  /** Asks the server for its state without taking it; null when that fails. */
  async function read() {
    try {
      return await readState();
    } catch {
      return null;
    }
  }

  return {
    state, applies, draft, setDraft: editDraft, expanded, error, setError, sectionRef, returnFocusRef,
    openPicker, discardPicker, collapse, accept, read,
  };
}
