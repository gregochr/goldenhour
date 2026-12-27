import { useCallback, useEffect, useState } from 'react';
import { getUserSubRegions } from '../api/userApi.js';
import { writesStillOut } from '../api/sharedWrites.js';
import readOrder from '../utils/readOrder.js';

/**
 * One reader's sub-region standing on the admin Users panel, read when the panel opens and again when the reader, their
 * role or the Lite limit changes. Reads are numbered ({@code utils/readOrder.js}), so an older one never lands over a
 * newer one, or over what a save answered with.
 *
 * @param {number} userId the reader
 * @param {string} role their role; a change of it reads again
 * @param {number} policyVersion bumped when the Lite limit is saved
 * @returns {{sub: {loading: boolean, state: object|null, error: boolean}, setSub: Function,
 *   loadSub: () => Promise<void>}} what is known, its setter for a save that answers with the new state, and a read
 *   that replaces it, which drops the state on failure
 */
export default function useReaderSubRegions(userId, role, policyVersion) {
  const [sub, setSub] = useState({ loading: true, state: null, error: false });

  const [order] = useState(readOrder);

  const loadSub = useCallback(async () => {
    const lands = order.start();
    try {
      const state = await getUserSubRegions(userId);
      if (lands()) setSub({ loading: false, state, error: false });
    } catch {
      if (lands()) setSub({ loading: false, state: null, error: true });
    }
  }, [userId, order]);

  const saved = useCallback((next) => {
    order.overtake();
    setSub(next);
  }, [order]);

  useEffect(() => {
    let live = true;
    const lands = order.start();
    getUserSubRegions(userId)
      .then((state) => { if (live && lands()) setSub({ loading: false, state, error: false }); })
      .catch(() => {
        // A refetch that fails keeps what is already loaded (a Change picks draft lives on it); only the
        // first load, with nothing to keep, clears the state.
        if (live && lands()) setSub((prev) => ({ loading: false, state: prev.state, error: true }));
      });
    return () => { live = false; };
  }, [userId, role, policyVersion, order]);

  // A lock clear sent from an earlier opening of this reader is still out: read again once it answers.
  useEffect(() => {
    let live = true;
    const out = writesStillOut([`lock:${userId}`]);
    if (out.length > 0) void Promise.allSettled(out).then(() => { if (live) void loadSub(); });
    return () => { live = false; };
  }, [userId, loadSub]);

  return { sub, setSub: saved, loadSub };
}
