import { useEffect, useRef, useState } from 'react';
import { getSubRegions } from '../api/subRegionApi.js';
import { pickerApplies } from '../utils/subRegionCopy.js';
import { pendingSave } from '../utils/subRegionSave.js';
import { ukDateStr } from '../utils/mapDates.js';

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
 * The Settings section's copy of the server's state, the reader's draft and whether the picker is open.
 * One draft serves every surface (inline, sheet, confirmation). It reads once on mount (not for an Admin,
 * who has no section; after any save still out from an earlier window), and when the section was asked for ({@code autoOpen}) it opens the picker and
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

  // One read on mount. An Admin has no section, so no request either.
  useEffect(() => {
    if (userRole === 'ADMIN') return undefined;
    let cancelled = false;
    const load = async () => {
      const answer = await readState();
      if (cancelled || !answer) return;
      setState(answer);
      setDraft(answer.status === 'FIRST_CHOICE' ? answer.suggested : heldIds(answer));
    };
    const saving = pendingSave();
    (saving ? saving.then(load) : load()).catch(() => {});
    return () => { cancelled = true; };
  }, [userRole]);

  const applies = pickerApplies(state);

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
    setDraft(heldIds(state));
    setError('');
    collapse();
  }

  /**
   * Takes a state the server sent. The draft is set to what it holds, unless {@code keepDraft}: then the
   * reader's edit stands over the fresh state.
   */
  function accept(answer, { keepDraft = false } = {}) {
    setState({ readOn: ukDateStr(), ...answer });
    if (!keepDraft) setDraft(heldIds(answer));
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
    state, applies, draft, setDraft, expanded, error, setError, sectionRef, returnFocusRef,
    openPicker, discardPicker, collapse, accept, read,
  };
}
