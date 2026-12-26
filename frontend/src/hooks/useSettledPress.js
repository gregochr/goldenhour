import { useCallback, useEffect, useRef } from 'react';
import { BUSY_VALUE, SETTLED_ATTRIBUTE, whenSettled } from '../utils/dialogHistory.js';

/**
 * A press that writes the address, held back while the dialog-history engine is still taking a closed dialog's
 * entry off (`docs/engineering/reference/plan-tab.md`, "Back").
 *
 * <p>The engine removes a closed dialog's entry with a `go(-1)` issued one task later. An address written while that
 * is waiting or in flight is undone when it lands, so the reader's press was lost. This runs the press at once when
 * the engine is idle (same task: nothing changes in the ordinary case) and otherwise after `whenSettled()`.
 *
 * <p>Only ONE press waits, and the last one wins. A waiting press is dropped, never run late, if the screen that made
 * it has unmounted (so also on sign-out), if the address has moved, or if a second `popstate` arrived (the engine's
 * own landing is one; the reader's Back is another). If the browser never answers, the engine gives up after two
 * timeouts (about 2 s) and the press then runs.
 */

/** The one waiting press: `{owner, stop}`, or null. */
let waiting = null;

/** Whether the engine has a reconcile, a deferred shrink or a traversal outstanding. */
export function historyBusy() {
  return document.documentElement.getAttribute(SETTLED_ATTRIBUTE) === BUSY_VALUE;
}

/** Forgets the waiting press, if it is this owner's (or whoever's it is, with no owner). */
function drop(owner) {
  if (!waiting || (owner && waiting.owner !== owner)) return;
  waiting.stop();
  waiting = null;
}

/** Runs `write` now, or once the history has settled. */
function pressSettled(owner, write) {
  drop();
  if (!historyBusy()) {
    write();
    return;
  }
  const address = window.location.hash;
  let pops = 0;
  const count = () => { pops += 1; };
  // Capture, so it is counted before the engine's own listener lets `whenSettled` callbacks run.
  window.addEventListener('popstate', count, true);
  const mine = { owner, stop: () => window.removeEventListener('popstate', count, true) };
  waiting = mine;
  void whenSettled().then(() => {
    if (waiting !== mine) return;
    drop();
    if (pops <= 1 && window.location.hash === address) write();
  });
}

/**
 * @returns {(write: () => void) => void} a stable function that runs a press's state change and address write
 *   together, at once or after the dialog history has settled; unmounting the caller drops a waiting one
 */
export default function useSettledPress() {
  const owner = useRef(null);
  if (owner.current === null) owner.current = {};
  useEffect(() => {
    const mine = owner.current;
    return () => drop(mine);
  }, []);
  return useCallback((write) => pressSettled(owner.current, write), []);
}
