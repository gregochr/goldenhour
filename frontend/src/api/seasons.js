/**
 * The season list (docs/engineering/place-highlights-plan.md section 4). `GET /api/seasons` is shared and carries no
 * personal data; the `/api/admin/seasons` endpoints are ADMIN only.
 */
import apiClient from './axiosClient.js';

const ADMIN_URL = '/api/admin/seasons';

/**
 * The enabled seasons that have at least one enabled place, ordered by start day.
 *
 * @returns {Promise<Array<{code: string, label: string, icon: string, when: string, reported: ?string,
 *   windows: Array<{start: string, end: string}>}>>}
 */
export async function fetchSeasons() {
  const response = await apiClient.get('/api/seasons');
  return response.data;
}

/**
 * Every season, as the admin edits it: the served row plus `startDay`, `endDay`, `outOn`, `overOn`, `enabled` and
 * `placeCount`.
 *
 * @returns {Promise<Array<object>>}
 */
export async function fetchAdminSeasons() {
  const response = await apiClient.get(ADMIN_URL);
  return response.data;
}

/** Adds a season. The server makes its code from the label. */
export async function addSeason(season) {
  const response = await apiClient.post(ADMIN_URL, season);
  return response.data;
}

/** Replaces a season's label, icon, dates, reports and switch. */
export async function updateSeason(code, season) {
  const response = await apiClient.put(`${ADMIN_URL}/${encodeURIComponent(code)}`, season);
  return response.data;
}

/** Deletes a season; the server answers 409 while places have it. */
export async function deleteSeason(code) {
  await apiClient.delete(`${ADMIN_URL}/${encodeURIComponent(code)}`);
}
