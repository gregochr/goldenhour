/**
 * The map's own localStorage filter keys, read/written fail-soft — a storage-denied browser
 * (Safari "Block all cookies", an enterprise site-data policy) throws `SecurityError` on bare
 * access, and several of these reads happen inside `useState` initializers, i.e. during render:
 * an unguarded throw there would crash the whole app, not just the map. Matches
 * the convention of the since-deleted `useLocalStorageState.js`.
 */
export function readMapFilter(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writeMapFilter(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable — the in-memory state still holds the value for this session.
  }
}
export function clearMapFilter(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage unavailable — nothing to clear.
  }
}
