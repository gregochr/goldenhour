import apiClient from './axiosClient.js';

/** Bounded: every card and map time waits on this answer, and axios has no default timeout. */
const TIMEOUT_MS = 10000;

/** True for a body that carries all four times the masthead and its popover draw. */
function hasTimes(data) {
  return Boolean(data?.civilDawn && data?.sunrise && data?.sunset && data?.civilDusk);
}

/**
 * Today's light at the caller's home — the masthead's sunrise and sunset.
 *
 * <p>Deliberately its own endpoint under `/api/user/settings`, not a field on the shared briefing
 * payload: the response names the caller's home postcode, and `/api/briefing` is ETag-revalidated,
 * which persists a body to a browser HTTP cache JavaScript cannot evict on logout. Same rule that
 * keeps the reach lens off that payload.
 *
 * <p>Resolves to `null` for a caller who has saved no home postcode — the normal first-run state,
 * answered by a `204` rather than an error, because the masthead has a designed empty state for it.
 * A failure is left to REJECT and is not folded onto that null: "no postcode saved" is a claim about
 * the reader's account, and a dropped connection is no evidence for it. `useTodaysLight` turns a
 * rejection into the no-answer state instead.
 *
 * <p>With an `originRegionId` the answer is the region base's light, labelled with the base's name
 * (the same `origin` the reach-verdicts call takes). An unknown or disabled region rejects (404);
 * the server never serves home's times under another name. Omitted, the call is exactly as before.
 *
 * @param {number|null} [originRegionId] the away origin's region id, or null/undefined for home
 * @returns {Promise<{label: string, shortLabel: string, civilDawn: string, sunrise: string,
 *   sunset: string, civilDusk: string}|null>}
 */
export async function getTodaysLight(originRegionId) {
  const hasOrigin = originRegionId !== null && originRegionId !== undefined;
  const response = hasOrigin
    ? await apiClient.get('/api/user/settings/light', { params: { origin: originRegionId }, timeout: TIMEOUT_MS })
    : await apiClient.get('/api/user/settings/light', { timeout: TIMEOUT_MS });
  // 204 leaves axios with an empty-string body. Checking for all four times rather than for the status
  // also rejects a malformed 200, which is the shape the renderer actually depends on.
  return hasTimes(response.data) ? response.data : null;
}
