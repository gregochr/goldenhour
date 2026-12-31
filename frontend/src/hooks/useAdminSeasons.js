/** Every season as the admin edits it, read when the screen that needs it mounts. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAdminSeasons } from '../api/seasons.js';
import { apiErrorMessage } from '../utils/apiError.js';

/**
 * `put` and `drop` apply a write's own answer at once, so the next write starts from what the server holds even if
 * the list cannot be read again.
 *
 * @returns {{seasons: ?Array<object>, error: string, reload: () => Promise<boolean>, put: (row: ?object) => void,
 *   drop: (code: string) => void}} `seasons` is null until the first answer
 */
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
  // A read already out was asked before the write, so it is left to lapse.
  const put = useCallback((row) => {
    if (!row?.code) return;
    asked.current += 1;
    setSeasons((current) => {
      const rows = current ?? [];
      return rows.some((s) => s.code === row.code)
        ? rows.map((s) => (s.code === row.code ? row : s))
        : [...rows, row];
    });
  }, []);
  const drop = useCallback((code) => {
    asked.current += 1;
    // Only a listed row can be deleted, so there is a list.
    setSeasons((current) => current.filter((s) => s.code !== code));
  }, []);
  useEffect(() => {
    void (async () => {
      await reload();
    })();
  }, [reload]);
  return { seasons, error, reload, put, drop };
}
