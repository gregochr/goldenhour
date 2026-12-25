import { useEffect, useRef, useState } from 'react';
import { getSubRegions } from '../api/subRegionApi.js';
import { pickerApplies } from '../utils/subRegionCopy.js';

/** The area ids the server says are held. */
function heldIds(answer) {
  return answer.picks.map((p) => p.areaId);
}

/**
 * The Settings section's copy of the server's state, the reader's draft and whether the picker is open.
 * One draft serves every surface (inline, sheet, confirmation). It reads once on mount (not for an Admin,
 * who has no section), and when the section was asked for ({@code autoOpen}) it opens the picker and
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
    getSubRegions()
      .then((answer) => {
        if (cancelled) return;
        setState(answer);
        setDraft(answer.status === 'FIRST_CHOICE' ? answer.suggested : heldIds(answer));
      })
      .catch(() => {});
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

  /** Takes a state the server sent after a save or a fresh read, with the draft set to what it holds. */
  function accept(answer) {
    setState(answer);
    setDraft(heldIds(answer));
  }

  async function reread() {
    try {
      accept(await getSubRegions());
      return true;
    } catch {
      // The status line stays as it was; the next open of Settings reads again.
      return false;
    }
  }

  return {
    state, applies, draft, setDraft, expanded, error, setError, sectionRef, returnFocusRef,
    openPicker, discardPicker, collapse, accept, reread,
  };
}
