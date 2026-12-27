/**
 * Which Further ahead rows start open, and the session memory of the reader's own open and close presses
 * (strip-back-plan.md, SB3; it began as collapse-and-topic-pips-plan.md §5).
 *
 * <p>Presentation only. Every row starts closed except the ones the reader watches, which start open (the 30-day rule
 * that opened everything near is gone). A press is remembered per entry id for the session
 * ({@code sessionStorage}, try/catch: storage can be unavailable, and then the in-memory state still holds the choice)
 * and overrides the default.
 */

/** The session key holding {@code {entryId: boolean}}, the reader's own open or close presses. */
export const COMING_UP_OPEN_KEY = 'comingUpEntryOpen';

/**
 * Whether a row starts open when the reader has not pressed it: only a watched one.
 *
 * @param {boolean} watched whether the reader watches the entry
 * @returns {boolean} true when the row starts open
 */
export function defaultEntryOpen(watched) {
  return watched === true;
}

/**
 * Whether a row is open: the reader's press if there is one, else the default.
 *
 * @param {{id: string}} view an entry view
 * @param {Object<string, boolean>} overrides the reader's presses, by entry id
 * @param {boolean} watched whether the reader watches the entry
 * @returns {boolean} true when the row is open
 */
export function isEntryOpen(view, overrides, watched) {
  const pressed = overrides?.[view.id];
  return typeof pressed === 'boolean' ? pressed : defaultEntryOpen(watched);
}

/** The reader's stored presses, or an empty object when there are none or storage is unavailable. */
export function readOpenOverrides() {
  try {
    const raw = sessionStorage.getItem(COMING_UP_OPEN_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Stores the reader's presses for the session; silently keeps them in memory only when storage fails. */
export function writeOpenOverrides(overrides) {
  try {
    sessionStorage.setItem(COMING_UP_OPEN_KEY, JSON.stringify(overrides));
  } catch {
    // Storage unavailable: the component state still holds the choice for this session.
  }
}
