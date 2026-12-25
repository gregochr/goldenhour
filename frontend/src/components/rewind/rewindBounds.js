/**
 * What a moment of your own may be: the bound the Rewind view and its custom-moment block share.
 */

/**
 * The backend's bound on a rewind, in days, until the payload has said what it is (`maxAgeDays`,
 * served beside the events off the filter's own constant). The custom-moment input is offered
 * while the events are still loading and after a failed load, and those two states are the only
 * readers of this copy; a loaded view, an empty roster included, reads the served figure.
 */
export const DEFAULT_MAX_AGE_DAYS = 3;

/** One day of 24 hours, in milliseconds. */
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a `datetime-local` value names a moment the backend will accept: readable, not in the
 * future, not more than `maxAgeDays` days ago. Mirrors `RewindFilter`'s own two bounds so the
 * button is disabled where the request would be a 400.
 */
export function customInRange(value, now = new Date(), maxAgeDays = DEFAULT_MAX_AGE_DAYS) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const ms = date.getTime();
  return ms <= now.getTime() && ms >= now.getTime() - maxAgeDays * DAY_MS;
}
