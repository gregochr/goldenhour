/**
 * The one way the app rewrites the current history entry's address for a screen of its own (no new entry, no
 * event), so that a press waiting for the history (`hooks/useSettledPress.js`) can tell such a rewrite from the
 * reader having gone somewhere else.
 */

const listeners = new Set();

/**
 * Rewrites the current entry's address, keeping its state.
 *
 * @param {string} url the new address, as {@code history.replaceState} takes it
 */
export function replaceAddress(url) {
  const from = window.location.hash;
  window.history.replaceState(window.history.state, '', url);
  listeners.forEach((listener) => listener(from, window.location.hash));
}

/**
 * @param {(from: string, to: string) => void} listener told the hash before and after each rewrite
 * @returns {() => void} stops telling it
 */
export function onAddressReplaced(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
