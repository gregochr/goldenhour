/**
 * The location saves that are out and the refusals no form was left to show, for Operations' Locations and Regions.
 * Held by the module, not a component: a form can be closed, and the tab left and reopened, before a save answers. The
 * same shape as {@code utils/travelWrites.js}. Sign-out and a page reload forget all of it.
 */
const saves = new Map();
let notices = [];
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

/** @returns {Array<{key: string, message: string}>} the refusals to say; the same array until something changes */
export const placeNotices = () => notices;

/** Drops the refused adds of one kind: opening the Add form again answers them. */
export function clearPlaceNoticesFor(prefix) {
  const kept = notices.filter((notice) => !notice.key.startsWith(prefix));
  if (kept.length !== notices.length) publish(kept);
}

/** Drops the notices whose key is {@code key} (a new try). */
export function clearPlaceNotice(key) {
  if (notices.some((notice) => notice.key === key)) publish(notices.filter((notice) => notice.key !== key));
}

/**
 * @returns {(key: string, message: string) => void} a reporter for a write sent now: it says nothing once the store
 *   has been forgotten, so the next account is not told of this one's writes
 */
export function placeNoticeSender() {
  const sent = session;
  return (key, message) => {
    if (sent === session) publish([...notices.filter((notice) => notice.key !== key), { key, message }]);
  };
}

/**
 * Keeps a location's save on the list until it answers.
 *
 * @param {number} id the location
 * @param {{name: string, values: object}} sent the place's name as it is listed, and the form as it was sent
 * @param {Promise<object>} done resolves with what became of it; never rejects
 * @returns {{name: string, values: object, done: Promise<object>, viewer: (Function|null)}} the entry;
 *   {@code viewer} is the form that last claimed the answer
 */
export function trackPlaceSave(id, { name, values }, done) {
  const entry = { name, values, done, viewer: null };
  saves.set(id, entry);
  clearPlaceNotice(`location:${id}`);
  void done.then(() => {
    if (saves.get(id) === entry) saves.delete(id);
  });
  return entry;
}

/** @returns {object|undefined} the save out for this location */
export const placeSaveOut = (id) => saves.get(id);

/** @returns {Array<object>} every save out */
export const placeSavesOut = () => [...saves.values()];

/** Forgets everything, at sign-out. */
export function forgetPlaceWrites() {
  session += 1;
  saves.clear();
  publish([]);
}
