/**
 * Listening for the address moving, from an effect, without losing a move made before the effect ran. A hook reads the
 * hash as it first renders and can only listen from an effect; a hash written between the two is never heard.
 */

/**
 * @param {string} seen {@code location.hash} as the caller first rendered
 * @param {() => void} onMove reads the address; called on each event, and at once when the hash is no longer {@code seen}
 * @param {string[]} [events] the window events that say the address moved
 * @returns {() => void} stops listening
 */
export default function followAddress(seen, onMove, events = ['hashchange']) {
  events.forEach((event) => window.addEventListener(event, onMove));
  if (window.location.hash !== seen) onMove();
  return () => events.forEach((event) => window.removeEventListener(event, onMove));
}
