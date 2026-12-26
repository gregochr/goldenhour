import { useCallback, useEffect, useState } from 'react';
import { getUsers } from '../api/userApi.js';

/**
 * The admin Users screen's list: read once on mount, and again when something on the screen changes an account.
 * Only the first read can fail out loud; a failed refresh keeps the list already on screen.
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
    void getUsers()
      .then((list) => { if (live) setUsers(list); })
      .catch(() => { if (live) setLoadError("Couldn't load users."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  return { users, loading, loadError, refreshUsers };
}
