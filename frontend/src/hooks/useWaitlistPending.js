import { useSyncExternalStore } from 'react';

/**
 * The waitlist ids with an invitation or a deletion out. It lives outside the components, so a panel that is closed and
 * reopened, and a tab that is left and opened again, still know the first request has not been answered: a second
 * invitation replaces the link the first email carries.
 */
const out = new Set();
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
 * @param {() => Promise<void>} request
 * @returns {Promise<void>} what the request settles with
 */
export async function trackWaitlistRequest(id, request) {
  out.add(id);
  changed();
  try {
    await request();
  } finally {
    out.delete(id);
    changed();
  }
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
