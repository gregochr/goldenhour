import apiClient from './axiosClient.js';

/**
 * The reader's plans (docs/engineering/plan-a-shoot-plan.md §3): a few places chosen for one sunrise or sunset. Personal
 * data, never cached. PRO_USER and ADMIN only: a Lite reader's call is a 403, so the caller does not make it.
 */
const BASE_URL = '/api/user/plans';

/** The path of one plan's one place. */
const placePath = (date, type, locationId) => `${BASE_URL}/${date}/${type}/places/${locationId}`;

/**
 * @typedef {object} TripPlan
 * @property {string} date `YYYY-MM-DD`
 * @property {'SUNRISE'|'SUNSET'} type
 * @property {number[]} locationIds in the order added
 * @property {?string} openedAt
 * @property {?string} outcomeDoneAt
 */

/** @returns {Promise<{plans: TripPlan[]}>} the reader's plans from yesterday on */
export async function fetchTripPlans() {
  const response = await apiClient.get(BASE_URL);
  return response.data;
}

/**
 * Adds or removes one place. Idempotent on the server; answers with the whole list. The fifth place is a 409 and an
 * ineligible add a 400, each with an {@code error} sentence to show.
 *
 * @param {string} date
 * @param {'SUNRISE'|'SUNSET'} type
 * @param {number} locationId
 * @param {boolean} on true to add, false to remove
 * @returns {Promise<{plans: TripPlan[]}>}
 */
export async function setTripPlanPlace(date, type, locationId, on) {
  const path = placePath(date, type, locationId);
  const response = on ? await apiClient.put(path) : await apiClient.delete(path);
  return response.data;
}

/**
 * The page's facts for one plan, computed on each read and storing nothing.
 *
 * @param {string} date
 * @param {'SUNRISE'|'SUNSET'} type
 * @returns {Promise<object>} the update (plan §3 "The bodies")
 */
export async function fetchTripPlanUpdate(date, type) {
  const response = await apiClient.get(`${BASE_URL}/${date}/${type}/update`);
  return response.data;
}

/**
 * Tells the server the page has opened by itself (the first call wins), so no device opens it again.
 *
 * @param {string} date
 * @param {'SUNRISE'|'SUNSET'} type
 */
export async function postTripPlanOpened(date, type) {
  await apiClient.post(`${BASE_URL}/${date}/${type}/opened`);
}

/**
 * Tells the server "How was it?" is finished with for this plan.
 *
 * @param {string} date
 * @param {'SUNRISE'|'SUNSET'} type
 */
export async function postTripPlanOutcomeDone(date, type) {
  await apiClient.post(`${BASE_URL}/${date}/${type}/outcome-done`);
}
