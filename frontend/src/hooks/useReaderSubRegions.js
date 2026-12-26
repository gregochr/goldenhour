import { useCallback, useEffect, useState } from 'react';
import { getUserSubRegions } from '../api/userApi.js';
import { writesStillOut } from '../api/sharedWrites.js';

/**
 * One reader's sub-region standing on the admin Users panel, read when the panel opens and again when the reader, their
 * role or the Lite limit changes.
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

  const loadSub = useCallback(async () => {
    try {
      const state = await getUserSubRegions(userId);
      setSub({ loading: false, state, error: false });
    } catch {
      setSub({ loading: false, state: null, error: true });
    }
  }, [userId]);

  useEffect(() => {
    let live = true;
    getUserSubRegions(userId)
      .then((state) => { if (live) setSub({ loading: false, state, error: false }); })
      .catch(() => {
        // A refetch that fails keeps what is already loaded (a Change picks draft lives on it); only the
        // first load, with nothing to keep, clears the state.
        if (live) setSub((prev) => ({ loading: false, state: prev.state, error: true }));
      });
    return () => { live = false; };
  }, [userId, role, policyVersion]);

  // A lock clear sent from an earlier opening of this reader is still out: read again once it answers.
  useEffect(() => {
    let live = true;
    const out = writesStillOut([`lock:${userId}`]);
    if (out.length > 0) void Promise.allSettled(out).then(() => { if (live) void loadSub(); });
    return () => { live = false; };
  }, [userId, loadSub]);

  return { sub, setSub, loadSub };
}
