import { useCallback, useEffect, useState } from 'react';
import { travelWrites } from '../utils/travelWrites.js';

/** The list without the one entry that has been read back. */
const without = (gone) => (list) => list.filter((other) => other !== gone);

/**
 * Reading the travel list: at once, again as each write that was out when the view opened answers, and after a save made
 * here. Until a range has been read back, its control stays held.
 *
 * @param {() => Promise<boolean>} load reads the list (stable)
 * @returns {{isBehind: (kind: string, id: (number|null)) => boolean, saveHeld: (id: number) => boolean,
 *   readSaved: (id: number) => Promise<void>}} whether an earlier view's write of this kind is not yet read back,
 *   whether Save must wait for this range (either an earlier view's save or one made here), and the read after a save
 */
export default function useTravelReadBack(load) {
  // The writes already out when this view opened, each until the list has been read again after it.
  const [atOpen] = useState(() => travelWrites().out);
  const [behind, setBehind] = useState(atOpen);
  // One entry for each save made here whose read back has not ended: the list may still show what was there before.
  const [unread, setUnread] = useState([]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  // The list above is read at once, so a write that never answers holds up nothing but its own control.
  useEffect(() => {
    let live = true;
    atOpen.forEach((write) => {
      void write.settled.then(async () => {
        if (!live) return;
        await load();
        if (live) setBehind(without(write));
      });
    });
    return () => { live = false; };
  }, [atOpen, load]);

  const isBehind = (kind, id) => behind.some((write) => write.kind === kind && write.id === id);
  const saveHeld = (id) => isBehind('save', id) || unread.some((wait) => wait.id === id);

  // Save waits for that range until the read ends, however it ends: a second save would put the old values back.
  const readSaved = useCallback(async (savedId) => {
    const wait = { id: savedId };
    setUnread((current) => [...current, wait]);
    await load();
    setUnread(without(wait));
  }, [load]);

  return { isBehind, saveHeld, readSaved };
}
