/**
 * The overall verdict words and every sentence built from them (docs/engineering/verdict-words-plan.md, R14), so
 * that renaming a word is one edit here. The public guide repeats the words; `landingGuideKeys.test.js` fails when
 * the two differ.
 *
 * <p>Imports nothing, and must stay that way: `verdictWord.js` reads it and may not reach `d3-geo`.
 */

/** Keyed by the served tier each word means. */
export const VERDICT_WORDS = Object.freeze({
  WORTH_IT: 'Worth it',
  MAYBE: 'Maybe',
  STAND_DOWN: 'Poor',
});

const { WORTH_IT, MAYBE, STAND_DOWN } = VERDICT_WORDS;

/** The accessible name of the heat field's colour key. */
export function fieldKeyLabel() {
  return `Colour key: the field runs from ${STAND_DOWN} to ${WORTH_IT}`;
}

/** What the tide overlay's Auto mode waits for. */
export function tideAutoHint() {
  return `Auto: shown when the light is ${MAYBE} or better and the coast is in view.`;
}

/**
 * @param {number} regionCount every region in scope
 * @param {string} qualifier where those regions are, with its leading space, or empty
 */
export function everyRegionPoorSentence(regionCount, qualifier) {
  return `${STAND_DOWN} in all ${regionCount} regions${qualifier} — nothing here is worth the drive on this window.`;
}

/**
 * @param {number} regionCount the regions sharing the word, fewer than all in scope
 * @param {string} qualifier the drive tier, with its leading space, or empty
 */
export function regionsPoorSentence(regionCount, qualifier) {
  return `${regionCount} regions are ${STAND_DOWN.toLowerCase()} for this window${qualifier} — `
    + 'nothing there is worth the drive.';
}

/** Why a night window wears none of the words. */
export function noNightVerdictSentence() {
  return `It has no ${WORTH_IT} / ${MAYBE} / ${STAND_DOWN} of its own and cannot be the week’s Best bet.`;
}

/** A 5★ place is Worth it with this mark as well. It is not one of the {@link VERDICT_WORDS}: nothing is served as it. */
export const STANDOUT_WORD = 'Standout';

/** The star filters' three floors, as words. */
export const FLOOR_WORDS = Object.freeze({ ANY: 'Any', MAYBE_UP: `${MAYBE} and up`, WORTH_IT });

/**
 * How many of a region's or a window's places are worth it, said beside that row's verdict word. Beside "Worth it"
 * the count may name the places; under any other word it must say what it counts, or "Maybe · 8 of 38 places" would
 * read as how many places there are.
 *
 * @param {number} count the places worth it
 * @param {number} total every place counted
 * @param {boolean} besideWorthIt whether the word beside it is "Worth it"
 */
export function worthItCount(count, total, besideWorthIt) {
  if (!besideWorthIt) return `${count} of ${total} ${WORTH_IT.toLowerCase()}`;
  return `${count} of ${total} ${total === 1 ? 'place' : 'places'}`;
}
