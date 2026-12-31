import apiClient from './axiosClient.js';

const URL = '/api/nights';

/**
 * The served nights ({@code GET /api/nights}, night-nav-plan.md Contract 1): every role, the UK today and the next
 * three nights, with the running night first before dawn. The reply is never cached by the server.
 *
 * <p>Throws on a failed request or a reply that is not the contract's shape, so the caller keeps what it last had.
 *
 * @param {?number|string} [originId] the away region the reader is planning from, or nullish for home
 * @returns {Promise<{currentNightEndsAt: ?string, nights: Array<object>}>}
 */
export async function getNights(originId) {
  const response = originId == null
    ? await apiClient.get(URL)
    : await apiClient.get(URL, { params: { origin: originId } });
  const data = response?.data;
  if (!data || !Array.isArray(data.nights)) throw new Error('nights: unexpected reply');
  return { currentNightEndsAt: data.currentNightEndsAt ?? null, nights: data.nights };
}
