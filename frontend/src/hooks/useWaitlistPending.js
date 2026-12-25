import { useSyncExternalStore } from 'react';

/**
 * The waitlist ids with an invitation or a deletion out, each with its request. It lives outside the components, so a
 * panel that is closed and reopened, and a tab that is left and opened again, still know the first request has not
 * been answered: a second invitation replaces the link the first email carries.
 */
const out = new Map();
const listeners = new Set();

function changed() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Runs a request for an entry and keeps the entry marked until it settles, whatever the outcome.
 *
 * @param {number} id the entry's id
 * @param {() => Promise<*>} request
 * @returns {Promise<*>} what the request settles with
 */
export function trackWaitlistRequest(id, request) {
  const run = request();
  out.set(id, run);
  changed();
  return run.finally(() => {
    out.delete(id);
    changed();
  });
}

/**
 * The requests out at this moment.
 *
 * @returns {{ids: Set<number>, settled: Promise<*>}|null} their ids and a promise for when all have settled, however
 *   they ended; null when nothing is out
 */
export function waitlistRequestsSettled() {
  if (out.size === 0) return null;
  return { ids: new Set(out.keys()), settled: Promise.allSettled([...out.values()]) };
}

/** Forgets every mark, for a test whose request is never answered. */
export function forgetWaitlistRequests() {
  out.clear();
  changed();
}

/**
 * Whether a request is out for the entry.
 *
 * @param {number|null} id the entry's id, or null for none
 * @returns {boolean}
 */
export default function useWaitlistPending(id) {
  return useSyncExternalStore(subscribe, () => out.has(id));
}
