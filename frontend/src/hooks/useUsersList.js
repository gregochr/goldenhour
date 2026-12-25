import { useCallback, useEffect, useState } from 'react';
import { getUsers } from '../api/userApi.js';
import { writesStillOut } from '../api/sharedWrites.js';

/**
 * The admin Users screen's list: read once on mount, and again when something on the screen changes an account.
 * Only the first read can fail out loud; a failed refresh keeps the list already on screen. An add or delete still out
 * when the screen is opened (sent before it was left) has the list read once more when it lands.
 *
 * @returns {{users: Array<object>, loading: boolean, loadError: string, refreshUsers: () => Promise<void>}}
 */
export default function useUsersList() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const refreshUsers = useCallback(async () => {
    try {
      setUsers(await getUsers());
    } catch {
      // Keep the list on screen if a refresh fails.
    }
  }, []);

  useEffect(() => {
    let live = true;
    const stillOut = writesStillOut(['add:', 'delete:']);
    const first = getUsers()
      .then((list) => { if (live) setUsers(list); })
      .catch(() => { if (live) setLoadError("Couldn't load users."); })
      .finally(() => { if (live) setLoading(false); });
    // After the first read, so that an older answer cannot land on top of this one.
    if (stillOut.length > 0) void Promise.allSettled([first, ...stillOut]).then(refreshUsers);
    return () => { live = false; };
  }, [refreshUsers]);

  return { users, loading, loadError, refreshUsers };
}
