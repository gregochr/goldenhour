/**
 * Refusals of the Scheduler's Run now, Pause and Resume that answered after the Scheduler was left, by job key. Held by
 * the module so that the Scheduler the admin comes back to can say them. Each holds until that job's next action.
 */
let refusals = {};
let session = 0;
const listeners = new Set();

function publish(next) {
  refusals = next;
  listeners.forEach((listener) => listener());
}

/** Calls {@code listener} after every change; returns the unsubscribe. */
export function subscribeSchedulerRefusals(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** @returns {Object<string, {message: string, said: boolean}>} the same object until something changes */
export const schedulerRefusals = () => refusals;

/** @returns {number} the sign-in the store now belongs to */
export const schedulerRefusalSession = () => session;

/** Keeps a refusal; one sent before the last sign-out is dropped. */
export function keepSchedulerRefusal(jobKey, message, sentIn) {
  if (sentIn !== session) return;
  publish({ ...refusals, [jobKey]: { message, said: false } });
}

/** A new action on the job answers its last refusal. */
export function dropSchedulerRefusal(jobKey) {
  if (!refusals[jobKey]) return;
  const next = { ...refusals };
  delete next[jobKey];
  publish(next);
}

/** Marks every refusal as told, so that it is not put in the toast again. */
export function markSchedulerRefusalsSaid() {
  if (!Object.values(refusals).some((one) => !one.said)) return;
  publish(Object.fromEntries(Object.entries(refusals).map(([key, one]) => [key, { ...one, said: true }])));
}

/** Forgets everything, at sign-out. */
export function forgetSchedulerRefusals() {
  session += 1;
  publish({});
}
