import { saveSubRegions } from '../api/subRegionApi.js';
import { clearSwrCache } from './swrCache.js';

/** The save that is out and whose it is, or null when none is. */
let pending = null;

/** Who is signed in, as `AuthContext` stores it: a sign-in without a page reload must not inherit a save. */
const signedIn = () => localStorage.getItem('goldenhour_username');

/**
 * Saves the reader's sub-region picks and, once the server has accepted them, drops every cached
 * briefing and forecast body (sub-regions-plan §5.4 S4): a body painted from the SWR cache was shaped
 * by the OLD picks. The caller then refetches (`App`'s `onSubRegionsSaved`).
 *
 * <p>The cache is cleared only on success: a refused save (400, 403, 409) changed nothing, so the
 * cached bodies are still right.
 *
 * @param {number[]} areaIds the sub-region ids to hold
 * @returns {Promise<import('../api/subRegionApi.js').SubRegionState>} the new state, from the PUT
 */
export function persistSubRegions(areaIds) {
  const request = saveSubRegions(areaIds).then((state) => {
    clearSwrCache();
    return state;
  });
  const mine = { reader: signedIn() };
  const done = () => {
    if (pending === mine) pending = null;
  };
  mine.settled = request.then(done, done);
  pending = mine;
  return request;
}

/**
 * The signed-in reader's save that is still out, if any: a Settings window closed and opened again waits for it
 * a while, so it shows what the server holds and not the picks from before the save.
 *
 * @returns {Promise<void>|null} resolves when that save has answered, either way
 */
export function pendingSave() {
  return pending?.reader === signedIn() ? pending.settled : null;
}

/** Test seam: a save a test never answers must not hold up the next test. */
export function forgetPendingSave() {
  pending = null;
}
