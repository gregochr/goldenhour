/**
 * The overall verdict words, with the place card's sky and tide words (docs/engineering/verdict-words-plan.md, R14),
 * so that renaming a word is one edit here. The sentences that type them are in `verdictSentences.js`, apart from
 * {@link worthItCount} and those of `moveSentences.js`, which the first load needs. The public guide repeats the words; `landingGuideKeys.test.js`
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

const { WORTH_IT, MAYBE, STAND_DOWN } = VERDICT_WORDS;

/** A 5★ place is Worth it with this mark as well. It is not one of the {@link VERDICT_WORDS}: nothing is served as it. */
export const STANDOUT_WORD = 'Standout';

/**
 * A rating said inside a sentence, where no mark can be drawn: "Worth it (Standout)" at 5, else the word. Ask's answers
 * write it the same way.
 *
 * @param {string} word the rating's word
 * @param {boolean} standout whether it is a Standout as well
 */
export function ratedPhrase(word, standout) {
  return standout ? `${word} (${STANDOUT_WORD})` : word;
}

/** A 5★ place named with its Standout, ahead of its name: the map header's and a This week card's best line. */
export function standoutLead(name) {
  return `${STANDOUT_WORD}: ${name}`;
}

/** Said of a reader's place, or of a day, where nothing reaches "Maybe". */
export const NOTHING_BETTER = `nothing better than ${STAND_DOWN}`;

/** Which way This week's change line says a window's outlook went. */
export const MOVEMENT_WORDS = Object.freeze({ UP: 'improving', DOWN: 'slipping' });

/** The star filters' three floors, as words. */
export const FLOOR_WORDS = Object.freeze({ ANY: 'Any', MAYBE_UP: `${MAYBE} and up`, WORTH_IT });

/** The rating half of the phone lens's one button, by floor id (screen-spec.md C5). */
export const LENS_RATING_WORDS = Object.freeze({ any: 'Any rating', 3: FLOOR_WORDS.MAYBE_UP, 4: `${WORTH_IT} only` });

/**
 * How many of a region's or a window's places are worth it. Beside a row's "Worth it" the count may name the places;
 * anywhere else it must say what it counts, or "Maybe · 8 of 38 places" would read as how many places there are.
 *
 * @param {number} count the places worth it
 * @param {number} total every place counted
 * @param {boolean} besideWorthIt whether the word beside it is "Worth it"
 * @param {string} [region] the region counted, where the row does not already name it
 */
export function worthItCount(count, total, besideWorthIt, region) {
  const counted = besideWorthIt ? (total === 1 ? 'place' : 'places') : WORTH_IT.toLowerCase();
  return `${count} of ${total} ${counted}${region ? ` in ${region}` : ''}`;
}
