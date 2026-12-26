import apiClient from './axiosClient.js';

/*
 * Access notes (access-notes-plan): how to get to a place and what could stop you. ADMIN only; the server answers
 * 403 to anyone else. Admin data on its own no-store path: never cached by the browser, never ETag-shared.
 */

const path = (locationId) => `/api/admin/location-notes/${locationId}`;

/**
 * @param {number} locationId the location
 * @returns {Promise<?object>} the note ({@code beforeText, parkingText, otherHoursText, tideText, source,
 *   checkedOn, statusLine, updatedAt}), or null when there is none (a 204)
 */
export async function fetchLocationNote(locationId) {
  const response = await apiClient.get(path(locationId));
  return response.status === 204 || !response.data ? null : response.data;
}

/**
 * Creates or replaces the whole note.
 *
 * @param {number} locationId the location
 * @param {{beforeText: string, parkingText: string, otherHoursText: string, tideText: string, source: string,
 *   checkedOn: ?string}} note every field; blanks are stored as none
 * @returns {Promise<object>} the note as stored
 */
export async function saveLocationNote(locationId, note) {
  const response = await apiClient.put(path(locationId), note);
  return response.data;
}

/**
 * Removes the note; succeeds when there was none.
 *
 * @param {number} locationId the location
 * @returns {Promise<void>}
 */
export async function removeLocationNote(locationId) {
  await apiClient.delete(path(locationId));
}
