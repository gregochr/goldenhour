/** Every season as the admin edits it, read when the screen that needs it mounts. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAdminSeasons } from '../api/seasons.js';
import { apiErrorMessage } from '../utils/apiError.js';

/** @returns {{seasons: ?Array<object>, error: string, reload: () => Promise<boolean>}} null until the first answer */
export default function useAdminSeasons() {
  const [seasons, setSeasons] = useState(null);
  const [error, setError] = useState('');
  const asked = useRef(0);
  const reload = useCallback(async () => {
    asked.current += 1;
    const mine = asked.current;
    try {
      const served = await fetchAdminSeasons();
      if (mine !== asked.current) return true;
      setSeasons(Array.isArray(served) ? served : []);
      setError('');
      return true;
    } catch (err) {
      if (mine === asked.current) setError(apiErrorMessage(err, 'Could not load the seasons.'));
      return false;
    }
  }, []);
  useEffect(() => {
    void (async () => {
      await reload();
    })();
  }, [reload]);
  return { seasons, error, reload };
}
