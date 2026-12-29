import apiClient from './axiosClient.js';

/**
 * How one place's forecast for one sunrise or sunset has moved (docs/engineering/forecast-moved-plan.md). Pro and Admin
 * only: a Lite account is refused 403, so the caller never asks for one. It reads stored forecasts and causes none.
 *
 * @param {number} locationId
 * @param {string} date `YYYY-MM-DD`
 * @param {'SUNRISE'|'SUNSET'} type
 * @returns {Promise<{points: Array<{at: string, state: 'RATED'|'NOT_RATED'|'STOOD_DOWN', stars: ?number,
 *   tooChangeable: boolean}>, move: ?{from: number, to: number, at: string, acrossGap: boolean}, reason: ?string,
 *   tooChangeable: boolean}>} oldest first; an empty {@code points} means there is nothing to draw, and the outer
 *   {@code tooChangeable} can still be true then (a place never rated)
 */
export async function fetchForecastHistory(locationId, date, type) {
  const response = await apiClient.get('/api/forecast/history', { params: { locationId, date, type } });
  return response.data;
}
