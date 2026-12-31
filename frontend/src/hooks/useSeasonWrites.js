/** The Seasons panel's writes: one at a time, each followed by a fresh read of the admin list and the served one. */
import { useRef, useState } from 'react';
import { addSeason, deleteSeason, updateSeason } from '../api/seasons.js';
import { useSeasons } from '../context/SeasonsContext.jsx';
import { apiErrorMessage } from '../utils/apiError.js';
import { deleteRefused, seasonBody } from '../utils/seasonAdmin.js';

/**
 * @param {{reload: function, put: function, drop: function}} list the admin list, from `useAdminSeasons`
 * @returns {{busy: boolean, failed: ?{key: string, message: string}, clear: function, save: function,
 *   patch: function, remove: function}} `save`, `patch` and `remove` resolve true when the write was made; a refusal
 *   is in `failed`, keyed by the season's code (`new` for an add)
 */
export default function useSeasonWrites({ reload, put, drop }) {
  const { reload: reloadServed } = useSeasons();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(null);
  const out = useRef(false);

  async function run(key, write, words) {
    if (out.current) return false;
    out.current = true;
    setBusy(true);
    setFailed(null);
    try {
      await write();
      await reload();
      void reloadServed();
      return true;
    } catch (err) {
      setFailed({ key, message: words(err) });
      return false;
    } finally {
      out.current = false;
      setBusy(false);
    }
  }

  const said = (err) => apiErrorMessage(err, 'Could not save this season.');
  return {
    busy,
    failed,
    clear: () => setFailed(null),
    save: (season, values) => run(
      season?.code ?? 'new',
      async () => put(await (season ? updateSeason(season.code, seasonBody(values)) : addSeason(seasonBody(values)))),
      said,
    ),
    patch: (season, change) => run(
      season.code,
      async () => put(await updateSeason(season.code, seasonBody({ ...season, ...change }))),
      said,
    ),
    remove: (season) => run(season.code, async () => {
      await deleteSeason(season.code);
      drop(season.code);
    }, (err) => (
      err?.response?.status === 409
        ? deleteRefused(season.label, season.placeCount)
        : apiErrorMessage(err, 'Could not delete this season.')
    )),
  };
}
