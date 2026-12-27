import { useEffect, useRef } from 'react';
import { sectionFacts } from '../utils/subRegionFacts.js';
import { ukDateStr } from '../utils/mapDates.js';

/**
 * How long a press waits for that read. A browser counts a press as the reader's for about five seconds; a
 * confirmation opened later gets no history entry of its own, so one Back would close Settings with it.
 */
const PRESS_WAIT_MS = 4000;

/**
 * Reading the state again when it was read on an earlier UK day, keeping the reader's edit.
 *
 * <p>One read at a time, shared by whoever asks while it is out; each asker judges the answer by its own edit. A
 * press holds the controls while it waits, at most {@link PRESS_WAIT_MS} (the read carries on and is still
 * taken), and is dropped if the reader leaves meanwhile ({@code abandon}, or Settings closing): nothing is saved,
 * and nothing is asked over a picker they have closed.
 *
 * @param {object} options
 * @param {object|null} options.state the server's state, with the UK day it was read ({@code readOn})
 * @param {number[]} options.draft the reader's edit
 * @param {function} options.read asks for the state; resolves null when that fails
 * @param {function} options.accept takes a state the server sent
 * @param {function} options.setConfirming closes a confirmation the fresh state no longer calls for
 * @param {function} options.setBusy holds the controls
 */
export function useSubRegionRedate({ state, draft, read, accept, setConfirming, setBusy }) {
  const readRef = useRef(null);
  // A press is waiting on a read; a second one must not act as well.
  const pressingRef = useRef(false);
  // Counts the times the reader has left: a press made before the last one is dropped.
  const leftRef = useRef(0);
  const abandon = () => { leftRef.current += 1; };
  useEffect(() => abandon, []);

  const isOld = () => state.readOn !== ukDateStr();

  async function readAgain() {
    const fresh = await read();
    if (!fresh) return null;
    accept(fresh, { keepDraft: true });
    if (!sectionFacts(fresh, draft, true).needsConfirm) setConfirming(false);
    return fresh;
  }

  /** Resolves the fresh state, or null when the read failed. */
  function redate() {
    readRef.current ??= readAgain().finally(() => { readRef.current = null; });
    return readRef.current;
  }

  /**
   * As {@link redate} for a press, with the controls held. Resolves the facts of the fresh state for the edit as
   * it was pressed, null when the read failed or took too long, and undefined when the reader left meanwhile.
   */
  async function heldRedate() {
    const left = leftRef.current;
    pressingRef.current = true;
    setBusy(true);
    let timer;
    const limit = new Promise((resolve) => { timer = setTimeout(resolve, PRESS_WAIT_MS, null); });
    try {
      const fresh = await Promise.race([redate(), limit]);
      if (left !== leftRef.current) return undefined;
      return fresh && sectionFacts(fresh, draft, true);
    } finally {
      clearTimeout(timer);
      pressingRef.current = false;
      setBusy(false);
    }
  }

  return { isOld, redate, heldRedate, pressingRef, abandon };
}
