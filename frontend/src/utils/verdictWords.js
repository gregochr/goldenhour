/**
 * The overall verdict words, with the place card's sky and tide words (docs/engineering/verdict-words-plan.md, R14),
 * so that renaming a word is one edit here. The sentences that type them are in `verdictSentences.js`, apart from
 * {@link worthItCount}, which the first load needs. The public guide repeats the words; `landingGuideKeys.test.js`
 * fails when the two differ.
 *
 * <p>Three sentences elsewhere take a word as a variable, so read them when renaming one:
 * `shapedWindowPanelNote` and `sharedNote` in `mapDrilldown.js`, and `beyondLeads` in `bestReachLine.js`.
 *
 * <p>Imports nothing, and must stay that way: `verdictWord.js` reads it and may not reach `d3-geo`.
 */

/** The place card's Red Sky and Golden Hour words, best first. */
export const SCORE_WORDS = Object.freeze({ STRONG: 'Strong', MODERATE: 'Moderate', WEAK: 'Weak' });

/** The place card's tide words. */
export const TIDE_WORDS = Object.freeze({ GOOD: 'Good', OFF: 'Off' });

/** Keyed by the served tier each word means. */
export const VERDICT_WORDS = Object.freeze({
  WORTH_IT: 'Worth it',
  MAYBE: 'Maybe',
  STAND_DOWN: 'Poor',
});

const { WORTH_IT, MAYBE } = VERDICT_WORDS;

/** A 5★ place is Worth it with this mark as well. It is not one of the {@link VERDICT_WORDS}: nothing is served as it. */
export const STANDOUT_WORD = 'Standout';

/** The star filters' three floors, as words. */
export const FLOOR_WORDS = Object.freeze({ ANY: 'Any', MAYBE_UP: `${MAYBE} and up`, WORTH_IT });

/**
 * How many of a region's or a window's places are worth it. Beside a row's "Worth it" the count may name the places;
 * anywhere else it must say what it counts, or "Maybe · 8 of 38 places" would read as how many places there are.
 *
 * @param {number} count the places worth it
 * @param {number} total every place counted
 * @param {boolean} besideWorthIt whether the word beside it is "Worth it"
 */
export function worthItCount(count, total, besideWorthIt) {
  if (!besideWorthIt) return `${count} of ${total} ${WORTH_IT.toLowerCase()}`;
  return `${count} of ${total} ${total === 1 ? 'place' : 'places'}`;
}
