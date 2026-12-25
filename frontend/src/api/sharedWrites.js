/**
 * Writes that must not go out twice. While one is out, a second press is given the first one's answer, however the
 * reader got back to the button. An entry, and with it anything its key holds, is dropped as soon as it is answered.
 */
const out = new Map();

/**
 * @param {string} key the action and what it acts on
 * @param {() => Promise<*>} send sends the request
 * @returns {Promise<*>} the answer of the request already out under this key, or of this one
 */
export function shareWhileOut(key, send) {
  let request = out.get(key);
  if (!request) {
    request = send().finally(() => {
      if (out.get(key) === request) out.delete(key);
    });
    out.set(key, request);
  }
  return request;
}

/**
 * @param {string[]} actions the start of the keys wanted, e.g. {@code delete:}
 * @returns {Array<Promise<*>>} the requests of those actions still out
 */
export function writesStillOut(actions) {
  return [...out].filter(([key]) => actions.some((action) => key.startsWith(action))).map(([, request]) => request);
}

/** Forgets every request still out, at sign-out. */
export function forgetSharedWrites() {
  out.clear();
}
