import { useCallback, useEffect, useRef, useState } from 'react';
import { getUsers } from '../api/userApi.js';
import { writesStillOut } from '../api/sharedWrites.js';

/**
 * The admin Users screen's list: read once on mount, and again when something on the screen changes an account.
 * Only the first read can fail out loud; a failed refresh keeps the list already on screen. An answer older than the
 * list already shown is dropped, so that a deleted row does not come back. An add or delete still out when the screen
 * is opened (sent before it was left) has the list read once more when it lands.
 *
 * @returns {{users: Array<object>, loading: boolean, loadError: string, refreshUsers: () => Promise<void>,
 *   retry: () => Promise<void>}} {@code retry} reads again after a failed first read; the failure stays until it does
 */
export default function useUsersList() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  // Reads are numbered as they are sent; `shown` is the number of the one on screen.
  const sent = useRef(0);
  const shown = useRef(0);

  const read = useCallback(async () => {
    sent.current += 1;
    const number = sent.current;
    const list = await getUsers();
    return { list, number };
  }, []);

  const show = useCallback(({ list, number }) => {
    if (number < shown.current) return;
    shown.current = number;
    setUsers(list);
  }, []);

  const refreshUsers = useCallback(async () => {
    try {
      show(await read());
    } catch {
      // Keep the list on screen if a refresh fails.
    }
  }, [read, show]);

  const retrying = useRef(false);
  const retry = useCallback(async () => {
    if (retrying.current) return;
    retrying.current = true;
    try {
      show(await read());
      setLoadError('');
    } catch {
      // The message and its Retry stay.
    } finally {
      retrying.current = false;
    }
  }, [read, show]);

  useEffect(() => {
    let live = true;
    const stillOut = writesStillOut(['add:', 'delete:']);
    void read()
      .then((answer) => { if (live) show(answer); })
      .catch(() => { if (live && shown.current === 0) setLoadError("Couldn't load users."); })
      .finally(() => { if (live) setLoading(false); });
    if (stillOut.length > 0) void Promise.allSettled(stillOut).then(refreshUsers);
    return () => { live = false; };
  }, [read, show, refreshUsers]);

  return { users, loading, loadError, refreshUsers, retry };
}
