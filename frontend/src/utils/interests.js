/**
 * What a reader shoots (night-nav-plan.md, contract 3): the two choices beside the always-on sunrise and sunset.
 * A server that does not send them (an older one, a mock) reads as events on, dark sky off.
 */
export const DEFAULT_INTERESTS = Object.freeze({ nightSkyEvents: true, darkSkyNights: false });

/** The pair a settings response carries, with the defaults for anything it does not. */
export function interestsOf(settings) {
  return {
    nightSkyEvents: settings?.nightSkyEvents !== false,
    darkSkyNights: settings?.darkSkyNights === true,
  };
}

/** Whether two pairs make the same two choices; a null pair matches nothing. */
export function sameInterests(a, b) {
  return a != null && b != null
    && a.nightSkyEvents === b.nightSkyEvents && a.darkSkyNights === b.darkSkyNights;
}

/**
 * The three fields a page record keeps. A server without them (an older one, a mock) reads as the defaults, and as
 * already asked, so it never prompts.
 */
export function interestsRecordOf(settings) {
  return { ...interestsOf(settings), interestsAsked: settings?.interestsAsked !== false };
}

/**
 * The record with an interests save's answer: only those three fields, so it cannot put back a home saved since the
 * answer was made. Nothing to patch while nothing is on record.
 */
export function patchInterests(record, settings) {
  return record.settings === undefined
    ? record : { ...record, settings: { ...record.settings, ...interestsRecordOf(settings) } };
}

/** An answer made before the newest interests save says nothing about them: the record's stay. */
export function mergeAnswer(next, prev, keepInterests) {
  if (!keepInterests || prev === undefined) return next;
  const { nightSkyEvents, darkSkyNights, interestsAsked } = prev;
  return { ...next, nightSkyEvents, darkSkyNights, interestsAsked };
}
