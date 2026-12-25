/**
 * The travel-day writes that are out, and the removals that were refused. Held by the module, not a component, because
 * the screen can be left and reopened before a write answers: the new view has to know, or it shows the old list and
 * lets the same write be sent again. A page reload forgets all of it.
 */
const out = new Set();
let failed = [];
let snapshot = { out: [], failed };
const listeners = new Set();

function publish() {
  snapshot = { out: [...out], failed };
  listeners.forEach((listener) => listener());
}

/** Calls {@code listener} after every change; returns the unsubscribe. */
export function subscribeTravelWrites(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * @returns {{out: Array<{kind: string, id: (number|null), settled: Promise<void>}>, failed: number[]}} the writes out
 *   and the ids whose removal was refused; the same object until something changes
 */
export function travelWrites() {
  return snapshot;
}

/** Whether a write of this kind is out for this range ({@code id} is null for an add). */
export function isWriteOut(kind, id) {
  return [...out].some((write) => write.kind === kind && write.id === id);
}

/**
 * Keeps a write on the list until it answers.
 *
 * @param {'add'|'save'|'remove'} kind what it does
 * @param {number|null} id the range it does it to (null for an add)
 * @param {Promise<*>} request the request
 * @returns {Promise<*>} the request, unchanged
 */
export function trackWrite(kind, id, request) {
  const write = { kind, id };
  const done = () => {
    if (out.delete(write)) publish();
  };
  write.settled = Promise.resolve(request).then(done, done);
  out.add(write);
  publish();
  return request;
}

/** Keeps, or with {@code refused} false forgets, that removing this range was refused. */
export function setRemovalRefused(id, refused) {
  const others = failed.filter((other) => other !== id);
  failed = refused ? [...others, id] : others;
  publish();
}

/** Forgets everything; for tests. */
export function resetTravelWrites() {
  out.clear();
  failed = [];
  publish();
}
