/**
 * Refusals of the admin Users screen's writes that answered after the screen, or the dialog, that sent them had gone.
 * Held by the module, not a component, so that the next Users screen can say them. Sign-out and a page reload forget
 * them.
 */
let refusals = [];
// Counts the times the store was forgotten, so an answer can tell it was sent before the last.
let session = 0;
const listeners = new Set();

function publish(next) {
  refusals = next;
  listeners.forEach((listener) => listener());
}

/** Calls {@code listener} after every change; returns the unsubscribe. */
export function subscribeUserRefusals(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** @returns {Array<{key: string, message: string}>} the same array until something changes */
export const userRefusals = () => refusals;

/** @returns {number} the sign-in the store now belongs to */
export const userRefusalSession = () => session;

/**
 * Keeps a refusal to be said. One from before the last sign-out is dropped.
 *
 * @param {string} key the action and what it was done to; a later one of the same replaces it
 * @param {string} message what to say, naming the reader
 * @param {number} sentIn {@link userRefusalSession} as it was when the write's form was opened
 */
export function keepUserRefusal(key, message, sentIn) {
  if (sentIn !== session) return;
  publish([...refusals.filter((other) => other.key !== key), { key, message }]);
}

/** A new try answers the last refusal of the same thing. */
export function dropUserRefusal(key) {
  if (refusals.some((other) => other.key === key)) publish(refusals.filter((other) => other.key !== key));
}

/** Forgets everything, at sign-out: the next account must not be told of this one's writes. */
export function forgetUserRefusals() {
  session += 1;
  publish([]);
}
