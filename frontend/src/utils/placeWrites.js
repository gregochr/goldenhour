/**
 * The writes of Operations' Locations and Regions that are out, and the notices no form was left to show. Held by the
 * module, not a component: a form can be closed, and the tab left and reopened, before a write answers. The same shape
 * as {@code utils/travelWrites.js}. Sign-out and a page reload forget all of it.
 *
 * <p>A write's key names what it writes: {@code location:{id}}, {@code region:{id}}, or for an add
 * {@code location-add:{name}} / {@code region-add:{name}}. {@code stale:{key}} is the notice of a good save whose list
 * could not be read again.
 */
const saves = new Map();
let notices = [];
// Numbers the notices as they are raised, so a read can tell which were up before it started.
let raised = 0;
// Counts the times the store was forgotten, so an answer can tell it was sent before the last.
let session = 0;
const listeners = new Set();

function publish(next) {
  notices = next;
  listeners.forEach((listener) => listener());
}

/** Calls {@code listener} after every change to the notices; returns the unsubscribe. */
export function subscribePlaceNotices(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * @returns {Array<{key: string, about: string, message: string}>} the notices to say; the same array until something
 *   changes
 */
export const placeNotices = () => notices;

/** @returns {number} taken as a read starts: the notices raised up to now */
export const placeNoticeMark = () => raised;

/**
 * Drops the notices whose key starts with {@code prefix} that were up by {@code mark}: a list read again answers its
 * {@code stale:} ones, but only a read that started after they were raised.
 */
export function clearPlaceNoticesFor(prefix, mark) {
  const kept = notices.filter((notice) => !notice.key.startsWith(prefix) || notice.at > mark);
  if (kept.length !== notices.length) publish(kept);
}

/** Drops the notice with this key (dismissed, or answered by a good save). */
export function clearPlaceNotice(key) {
  if (notices.some((notice) => notice.key === key)) publish(notices.filter((notice) => notice.key !== key));
}

/**
 * @returns {(key: string, about: string, message: string) => void} a reporter for a write sent now ({@code about} is
 *   the place it names): it says nothing once the store has been forgotten, so the next account is not told of this
 *   one's writes
 */
export function placeNoticeSender() {
  const sent = session;
  return (key, about, message) => {
    if (sent !== session) return;
    raised += 1;
    publish([...notices.filter((notice) => notice.key !== key), { key, about, message, at: raised }]);
  };
}

/**
 * Keeps a write on the list until it answers. A new save of a place answers the last notice about it.
 *
 * @param {string} key what it writes
 * @param {{name: string, values: object, mode: (string|undefined)}} sent the place's name as it is listed, the form's
 *   fields as they were sent, and which form sent them
 * @param {Promise<object>} done resolves with what became of it; never rejects
 * @returns {object} the entry: {@code key}, what was sent, {@code done} and {@code viewer}, the form that last claimed
 *   the answer
 */
export function trackPlaceSave(key, sent, done) {
  const entry = { ...sent, key, done, viewer: null };
  saves.set(key, entry);
  // A failed add's notice stays until an add of that name succeeds.
  if (!key.includes('-add:')) clearPlaceNotice(key);
  clearPlaceNotice(`stale:${key}`);
  void done.then(() => {
    if (saves.get(key) === entry) saves.delete(key);
  });
  return entry;
}

/** @returns {object|undefined} the write out for this key */
export const placeSaveOut = (key) => saves.get(key);

/** @returns {Array<object>} every write out whose key starts with {@code prefix} */
export const placeSavesOut = (prefix) => [...saves.values()].filter((save) => save.key.startsWith(prefix));

/** Forgets everything, at sign-out. */
export function forgetPlaceWrites() {
  session += 1;
  saves.clear();
  publish([]);
}
