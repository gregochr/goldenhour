import { DEFAULT_INTERESTS } from './interests.js';

/**
 * The reader's night interests (night-nav-plan.md Contract 3; slice B1 serves them as {@code interests} on the
 * reader settings). One accessor, so an absent answer means the same everywhere: night-sky events on, dark sky off.
 *
 * @param {?{nightSkyEvents: ?boolean, darkSkyNights: ?boolean}} interests
 * @returns {{nightSkyEvents: boolean, darkSkyNights: boolean}}
 */
export function readInterests(interests) {
  return {
    nightSkyEvents: interests?.nightSkyEvents ?? DEFAULT_INTERESTS.nightSkyEvents,
    darkSkyNights: interests?.darkSkyNights ?? DEFAULT_INTERESTS.darkSkyNights,
  };
}

/** Whether the reader has any night interest at all; with none the Night segment is hidden. */
export function hasNightInterest(interests) {
  const { nightSkyEvents, darkSkyNights } = readInterests(interests);
  return nightSkyEvents || darkSkyNights;
}
