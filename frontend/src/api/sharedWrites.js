/**
 * Writes that must not go out twice. While one is out, a second press is given the first one's answer, however the
 * reader got back to the button. A refusal goes to the latest press alone, so that it is said once, where the admin
 * last asked. An entry, and with it anything its key holds, is dropped as soon as it is answered.
 */
const out = new Map();

/**
 * @param {string} key the action and what it acts on
 * @param {() => Promise<*>} send sends the request
 * @returns {Promise<*>} the answer of the request already out under this key, or of this one; an earlier caller's
 *   promise never settles on a refusal
 */
export function shareWhileOut(key, send) {
  let entry = out.get(key);
  if (!entry) {
    const fresh = { presses: 0 };
    fresh.request = send().finally(() => {
      if (out.get(key) === fresh) out.delete(key);
    });
    out.set(key, fresh);
    entry = fresh;
  }
  entry.presses += 1;
  const press = entry.presses;
  return entry.request.catch((error) => {
    if (press === entry.presses) throw error;
    return new Promise(() => {});
  });
}

/**
 * @param {string[]} actions the start of the keys wanted, e.g. {@code delete:}
 * @returns {Array<Promise<*>>} the requests of those actions still out
 */
export function writesStillOut(actions) {
  return [...out].filter(([key]) => actions.some((action) => key.startsWith(action))).map(([, entry]) => entry.request);
}

/** Forgets every request still out, at sign-out. */
export function forgetSharedWrites() {
  out.clear();
}
