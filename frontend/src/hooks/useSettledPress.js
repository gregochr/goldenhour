import { useCallback, useEffect, useRef } from 'react';
import { onAddressReplaced } from '../utils/addressWrite.js';
import { isSettled, whenSettled } from '../utils/dialogHistory.js';

/**
 * A press that writes the address, held back while the dialog-history engine is still taking a closed dialog's
 * entry off (`docs/engineering/reference/plan-tab.md`, "Back").
 *
 * <p>The engine removes a closed dialog's entry with a `go(-1)` issued one task later. An address written while that
 * is waiting or in flight is undone when it lands, so the reader's press was lost. This runs the press at once when
 * the engine is idle (same task: nothing changes in the ordinary case) and otherwise after `whenSettled()`.
 * A caller holds its whole press (state and address), so a waiting press never leaves the screen half changed.
 *
 * <p>Only ONE press waits, and the last one wins: two DIFFERENT presses in one wait keep only the second. A waiting
 * press is dropped, never run late, if the component that made it has unmounted, if the reader has gone to another
 * address, or if a second `popstate` arrived (the engine's own landing is one; the reader's Back is another). A
 * rewrite of the current entry (`utils/addressWrite.js`) is not a move. Sign-out unmounts the Operations screens and
 * so drops their presses; Operations' own open and close are held by the App, which stays mounted. If the engine
 * never settles (the browser never answers), it gives up after two timeouts (about 2 s) and the press then runs.
 *
 * <p>What follows from a server's answer or an effect is not a press: it passes {@code {yielding: true}} and does
 * nothing when a reader's press is waiting.
 */

/** The one waiting press: `{owner, yielding, stop}`, or null. */
let waiting = null;

/** Forgets the waiting press, if it is this owner's (or whoever's it is, with no owner). */
function drop(owner) {
  if (!waiting || (owner && waiting.owner !== owner)) return;
  waiting.stop();
  waiting = null;
}

/** Runs `write` now, or once the history has settled. */
function pressSettled(owner, write, yielding) {
  if (yielding && waiting && !waiting.yielding) return;
  drop();
  if (isSettled()) {
    write();
    return;
  }
  // Where the reader may still be when the history settles: here, or here as since rewritten. Both, because a rewrite
  // made while the closed dialog's entry is current is undone by the landing.
  const here = new Set([window.location.hash]);
  const unfollow = onAddressReplaced((from, to) => { if (here.has(from)) here.add(to); });
  let pops = 0;
  const count = () => { pops += 1; };
  // Capture, so it is counted before the engine's own listener lets `whenSettled` callbacks run.
  window.addEventListener('popstate', count, true);
  const stop = () => {
    unfollow();
    window.removeEventListener('popstate', count, true);
  };
  const mine = { owner, yielding, stop };
  waiting = mine;
  void whenSettled().then(() => {
    if (waiting !== mine) return;
    drop();
    if (pops <= 1 && here.has(window.location.hash)) write();
  });
}

/**
 * @returns {(write: () => void, options?: {yielding: boolean}) => void} a stable function that runs a press's state
 *   change and address write together, at once or after the dialog history has settled; unmounting the caller drops a
 *   waiting one. Only a literal {@code yielding: true} counts (a click handler may pass its event)
 */
export default function useSettledPress() {
  const owner = useRef(null);
  if (owner.current === null) owner.current = {};
  useEffect(() => {
    const mine = owner.current;
    return () => drop(mine);
  }, []);
  return useCallback((write, options) => pressSettled(owner.current, write, options?.yielding === true), []);
}
