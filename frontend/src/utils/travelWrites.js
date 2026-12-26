/**
 * The travel-day writes that are out, the ids removed, the removals refused and the other refusals no form was left to
 * show. Held by the module, not a component, because
 * the screen can be left and reopened before a write answers: the new view has to know, or it shows the old list and
 * lets the same write be sent again. Sign-out and a page reload forget all of it.
 */
const out = new Set();
let failed = [];
// Those of the failed removals that had no answer, so may have been made.
let unanswered = [];
let removed = [];
let refusals = [];
// Counts the times the store was forgotten, so an answer can tell it was sent before the last.
let session = 0;
let snapshot = {
  out: [], failed, unanswered, removed, refusals,
};
const listeners = new Set();

function publish() {
  snapshot = {
    out: [...out], failed, unanswered, removed, refusals,
  };
  listeners.forEach((listener) => listener());
}

/** Calls {@code listener} after every change; returns the unsubscribe. */
export function subscribeTravelWrites(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * @returns {{out: Array<{kind: string, id: (number|null), settled: Promise<void>}>, failed: number[],
 *   unanswered: number[], removed: number[], refusals: Array<{kind: string, id: (number|null), days: object, message: string}>}} the writes
 *   out, the ids whose removal was refused, the ids removed and the refused adds and saves; the same object until
 *   something changes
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
 * @returns {Promise<*>} the request's answer; one that arrives after the store was forgotten never settles, so that
 *   nothing is recorded or said for it
 */
export function trackWrite(kind, id, request) {
  const write = { kind, id };
  const done = () => {
    if (out.delete(write)) publish();
  };
  write.settled = Promise.resolve(request).then(done, done);
  out.add(write);
  // A new try answers the last refusal of the same thing.
  refusals = refusals.filter((other) => other.kind !== kind || other.id !== id);
  publish();
  const sent = session;
  const forgotten = () => new Promise(() => {});
  return request.then(
    (answer) => (sent === session ? answer : forgotten()),
    (error) => {
      if (sent === session) throw error;
      return forgotten();
    },
  );
}

/**
 * Keeps, or with {@code refused} false forgets, that removing this range failed; {@code lost} when it had no answer.
 */
export function setRemovalRefused(id, refused, lost = false) {
  const others = failed.filter((other) => other !== id);
  failed = refused ? [...others, id] : others;
  unanswered = [...unanswered.filter((other) => other !== id), ...(refused && lost ? [id] : [])];
  publish();
}

/** Records a range as gone: an older read must not bring it back. */
export function setRemoved(id) {
  removed = [...removed, id];
  refusals = refusals.filter((other) => other.id !== id);
  publish();
}

/** Whether two refusals are of the same thing. Adds have no id, so theirs are told apart by their days. */
function sameRefusal(a, b) {
  if (a.kind !== b.kind || a.id !== b.id) return false;
  return a.id !== null || (a.days.startDate === b.days.startDate && a.days.endDate === b.days.endDate);
}

/** Keeps a refused add ({@code id} null) or save for the list to say, naming its {@code days}. */
export function reportRefusal(refusal) {
  refusals = [...refusals.filter((other) => !sameRefusal(other, refusal)), refusal];
  publish();
}

/** Records a range a write found already removed elsewhere, for the list to say. */
export function reportGone(id, days) {
  setRemoved(id);
  reportRefusal({ kind: 'gone', id, days });
}

/** Drops one refusal the reader has dismissed; {@code days} tells one add from another. */
export function dropRefusal(kind, id, days) {
  refusals = refusals.filter((other) => (days
    ? !sameRefusal(other, { kind, id, days })
    : other.kind !== kind || other.id !== id));
  publish();
}

/** Drops the refused adds, and the ranges found gone, that the list is saying. */
export function clearAddRefusals() {
  const stays = refusals.filter((refusal) => refusal.kind !== 'add' && refusal.kind !== 'gone');
  if (stays.length === refusals.length) return;
  refusals = stays;
  publish();
}

/** Forgets everything, at sign-out: the next account must not be told of this one's writes. */
export function forgetTravelWrites() {
  session += 1;
  out.clear();
  failed = [];
  unanswered = [];
  removed = [];
  refusals = [];
  publish();
}
