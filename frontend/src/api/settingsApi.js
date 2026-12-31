import apiClient from './axiosClient.js';

const BASE_URL = '/api/user/settings';

/**
 * Fetches the current user's settings (profile + home location).
 * @returns {Promise<Object>} UserSettingsResponse
 */
export async function getSettings() {
  const response = await apiClient.get(BASE_URL);
  return response.data;
}

/**
 * How long a typed lookup may take. The server allows itself 10 s to connect to the postcode service and 30 s to
 * read its answer, so anything shorter would call a good, slow answer a failure.
 */
const LOOKUP_TIMEOUT_MS = 45000;

/**
 * Looks up a UK postcode, returning coordinates and place name.
 * @param {string} postcode
 * @returns {Promise<Object>} PostcodeLookupResult
 */
export async function lookupPostcode(postcode) {
  // Bounded: axios has no default timeout, and a lookup that never settled would stay "Looking up…".
  const response = await apiClient.post(`${BASE_URL}/home/lookup`, { postcode }, { timeout: LOOKUP_TIMEOUT_MS });
  return response.data;
}

/**
 * Finds the UK postcode nearest a device position (the "Use my location" link).
 *
 * <p>Answers the same shape as {@link lookupPostcode}. A 400 means no UK postcode was found there
 * (or the coordinates were not valid); a 502 means postcodes.io was unreachable. The caller tells
 * the two apart by `error.response.status`.
 *
 * @param {number} latitude degrees, -90..90
 * @param {number} longitude degrees, -180..180
 * @returns {Promise<Object>} PostcodeLookupResult
 */
export async function reverseLookupPostcode(latitude, longitude) {
  const response = await apiClient.post(`${BASE_URL}/home/reverse`, { latitude, longitude });
  return response.data;
}

/**
 * Saves the user's confirmed home location.
 * @param {string} postcode
 * @param {number} latitude
 * @param {number} longitude
 * @param {number|null} [localRadiusMiles] Local radius in miles (Ask's nearHome), or null to leave the
 *        stored value alone — omitting it is not a reset.
 * @returns {Promise<Object>} UserSettingsResponse
 */
export async function saveHome(postcode, latitude, longitude, localRadiusMiles = null) {
  // Bounded: the dialog sends these one at a time, so a request that never settled would hold back every
  // later one, and axios has no default timeout.
  const response = await apiClient.put(`${BASE_URL}/home`, {
    postcode, latitude, longitude, localRadiusMiles,
  }, { timeout: 10000 });
  return response.data;
}

/**
 * Recalculates drive times from the user's home to all locations.
 * @returns {Promise<Object>} DriveTimeRefreshResponse
 */
export async function refreshDriveTimes() {
  const response = await apiClient.post(`${BASE_URL}/drive-times/refresh`);
  return response.data;
}

/**
 * Saves the caller's Map tab tide mode (map-mobile-sheet-plan.md M4).
 *
 * <p>Its own endpoint, a tide mode is not
 * home-derived, so folding it into `saveHome` would deserialise the home fields to null and wipe a
 * saved postcode.
 *
 * @param {'auto'|'always'|'off'} mapTideMode which tide cues the phone Map tab shows
 * @returns {Promise<Object>} UserSettingsResponse
 */
export async function saveMapTideMode(mapTideMode) {
  const response = await apiClient.put(`${BASE_URL}/map-tide-mode`, { mapTideMode });
  return response.data;
}

/**
 * Records that the caller has just looked at the "Coming up" tab (plan D3/P5) — the badge's only
 * write. Its own endpoint rather than fields on `saveHome`: this is not home-derived, so folding it into that request would deserialise the home
 * fields to null and wipe a saved postcode. No request body: "now" is the server's clock.
 *
 * @returns {Promise<Object>} UserSettingsResponse, with the freshly updated `comingUpLastSeenDate`
 */
export async function markComingUpSeen() {
  const response = await apiClient.put(`${BASE_URL}/coming-up-seen`);
  return response.data;
}

/**
 * Fetches the caller's reach — drive minutes and distance — for the whole enabled roster.
 *
 * <p>The per-user half of the window-first spot strip's two-contract join. It is deliberately
 * separate from `/api/briefing`, which is ETag-revalidated and therefore persists its body to a
 * browser HTTP cache JavaScript cannot evict on logout; `HttpCachingConfig` keeps
 * `/api/user/settings*` out of that filter for exactly this reason. The client joins the two on
 * `locationId`.
 *
 * <p>Every enabled location is present, with null figures for a caller who has saved no home
 * postcode — the normal first-run state. An absent figure means "unknown", never "out of reach", unless
 * `driveStatus` says `UNROUTABLE`: the home was fully measured after the place last moved and there is no
 * route (reach-scoped-card-plan D1), which a finite reach tier drops. `PENDING` is still unknown.
 *
 * <p>`driveTo` names the place's drive point ("Glenridding") when its minutes are measured to one rather than to the
 * pin (R1c); it is absent otherwise, and the miles are always to the pin.
 *
 * @returns {Promise<Array<{locationId: number, driveMinutes?: number, distanceMiles?: number,
 *   driveStatus: 'MEASURED'|'PENDING'|'UNROUTABLE', driveTo?: string}>>}
 */
export async function getReach() {
  const response = await apiClient.get(`${BASE_URL}/reach`);
  return response.data;
}

/**
 * Fetches the Plan headline recomputed for each drive tier (reach-scoped-card-plan R2): every window's verdict,
 * mean, confidence, pick and per-region verdicts when only the places inside 45, 90 and 150 minutes count.
 *
 * <p>Personal (it follows the caller's drive times or the chosen base's), so it lives under
 * `/api/user/settings` and is never ETag-cached. All three tiers arrive in one body so a tier tap is a lookup and
 * never a request. Pro and Admin only: a Lite account is 403, and the caller must not ask for one.
 *
 * <p>The body names the `briefingVersion` it was computed from. The caller discards an answer whose version is
 * not the briefing it holds, and refetches once.
 *
 * @param {?number} [originId] the away origin's region id, or null/undefined for home. A region with no base is 400
 * @returns {Promise<{measured: boolean, briefingVersion?: string, tiers: Object<string, Array<Object>>}>}
 */
export async function getReachVerdicts(originId) {
  const response = await apiClient.get(`${BASE_URL}/reach-verdicts`, {
    params: originId == null ? undefined : { origin: originId },
  });
  return response.data;
}

/**
 * Records that the caller has dismissed the one-time "set your home postcode" prompt (login-
 * registration plan §2 #3). Its own endpoint with no body, matching `markComingUpSeen`: "now" is the
 * server's clock, and folding it into `saveHome` would deserialise the home fields to null and wipe
 * a saved postcode. Idempotent on the server.
 *
 * <p>⚠️ The response is a settings response whose `homePlaceName` is ALWAYS null (the server does
 * not geocode on a write), exactly as `markComingUpSeen`'s is — apply it to the page's settings
 * record only through the hook's reporter, which keeps the place name already on record.
 *
 * @returns {Promise<Object>} UserSettingsResponse, with `postcodePromptDue` now false
 */
export async function markPostcodePromptDismissed() {
  // Bounded: the prompt that awaits this holds the app inert, and axios has no default timeout.
  const response = await apiClient.put(`${BASE_URL}/postcode-prompt-dismissed`, undefined, { timeout: 10000 });
  return response.data;
}

/**
 * Saves what the caller shoots (night-nav-plan.md, contract 3) and marks the question asked. Both fields are
 * required. Every role.
 *
 * @param {{nightSkyEvents: boolean, darkSkyNights: boolean}} interests
 * @returns {Promise<Object>} UserSettingsResponse
 */
export async function saveInterests({ nightSkyEvents, darkSkyNights }) {
  // Bounded: the Settings dialog sends these one at a time, and the first-visit prompt holds the app inert.
  const response = await apiClient.put(
    `${BASE_URL}/interests`, { nightSkyEvents, darkSkyNights }, { timeout: 10000 },
  );
  return response.data;
}

/**
 * Records that the caller dismissed the "What do you shoot?" question; changes nothing else. No body, idempotent,
 * every role.
 *
 * @returns {Promise<Object>} UserSettingsResponse, with `interestsAsked` now true
 */
export async function markInterestsDismissed() {
  const response = await apiClient.put(`${BASE_URL}/interests-dismissed`, undefined, { timeout: 10000 });
  return response.data;
}

/**
 * Records that the caller dismissed the one-time "Your places appear here" hint (screen-spec.md D8). The
 * `markPostcodePromptDismissed` shape: its own endpoint, no body, idempotent, open to every role (a Lite reader sees
 * the hint too). The server stamps the same flag on the reader's first favourite of any kind.
 *
 * @returns {Promise<Object>} UserSettingsResponse, with `placesHintDue` now false
 */
export async function markPlacesHintDismissed() {
  const response = await apiClient.put(`${BASE_URL}/places-hint-dismissed`, undefined, { timeout: 10000 });
  return response.data;
}
