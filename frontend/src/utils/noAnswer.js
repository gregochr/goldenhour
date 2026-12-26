/**
 * Whether a write got no answer at all (a timeout, a lost connection, or a gateway's 502, 503 or 504 in the server's
 * place): nobody knows then whether it was made.
 *
 * @param {object} err what the request rejected with
 * @returns {boolean} false for a refusal, which is an answer
 */
export function noAnswer(err) {
  if (err?.response) return [502, 503, 504].includes(err.response.status);
  return Boolean(err?.request) || ['ECONNABORTED', 'ERR_NETWORK', 'ETIMEDOUT'].includes(err?.code);
}
