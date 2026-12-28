/**
 * How one rating is shown (docs/engineering/verdict-words-plan.md, phase 3; night-words-plan.md): a sunrise or sunset
 * that has not passed speaks a word, and so does any aurora or astro night; a sunrise or sunset that has passed keeps
 * the number of stars (R13). A surface that can show either form asks here which one, so the two cannot mix on one
 * screen; a sentence that is only ever told in stars writes its own.
 */
import { isNightType, NIGHT_TYPE } from './askNights.js';
import { verdictWord } from './verdictWord.js';
import { FLOOR_WORDS, STANDOUT_WORD, VERDICT_WORDS } from './verdictWords.js';

/** The one rating that is Standout as well as Worth it (R2). */
const STANDOUT_RATING = 5;

/**
 * Whether a night kind has a Standout, the one place that says. A sunrise or sunset always does, and so does aurora. A
 * dark-sky (astro) night never does (owner, night-words-plan.md N10): any clear, moonless night scores 5, so whole
 * regions would turn Standout at once. A 5 there is an ordinary "Worth it", and still sorts above a 4.
 */
const NIGHT_STANDOUT = Object.freeze({ [NIGHT_TYPE.AURORA]: true, [NIGHT_TYPE.ASTRO]: false });

/** The shape each word is drawn as ({@code VerdictMark}). */
const MARK_BY_WORD = Object.freeze({
  [VERDICT_WORDS.WORTH_IT]: 'worth-it',
  [VERDICT_WORDS.MAYBE]: 'maybe',
  [VERDICT_WORDS.STAND_DOWN]: 'poor',
});

/** The four marks in the order a key lists them, best first, each with a rating that wears it. */
const MARK_KEY = Object.freeze([
  { rating: 5, label: STANDOUT_WORD },
  { rating: 4, label: VERDICT_WORDS.WORTH_IT },
  { rating: 3, label: VERDICT_WORDS.MAYBE },
  { rating: 2, label: VERDICT_WORDS.STAND_DOWN },
]);

/**
 * Whether a window of this kind marks a 5 as Standout.
 *
 * @param {?string} [eventType] as {@link speaksWords}'; absent reads as sunrise or sunset
 * @returns {boolean}
 */
export function usesStandout(eventType) {
  return NIGHT_STANDOUT[eventType] ?? true;
}

/**
 * The key's rows for a window of this kind: a kind with no Standout does not list one.
 *
 * @param {?string} [eventType]
 * @returns {ReadonlyArray<{rating: number, label: string}>} best first
 */
export function markKeyFor(eventType) {
  return usesStandout(eventType) ? MARK_KEY : MARK_KEY.slice(1);
}

/**
 * Whether a window's ratings are told in words.
 *
 * @param {object} window
 * @param {?string} window.eventType {@code SUNRISE}, {@code SUNSET}, {@code ASTRO}, {@code AURORA} or high water
 * @param {boolean} [window.past] whether it has passed. A night ignores it: an ended night is only the one still on
 *   screen and cannot be rated afterwards, so it keeps its words
 * @returns {boolean}
 */
export function speaksWords({ eventType, past }) {
  return isNightType(eventType) || !past;
}

/**
 * One rating, ready to draw and to speak.
 *
 * @param {number} rating 1 to 5
 * @param {boolean} words {@link speaksWords} of the window it belongs to
 * @param {?string} [eventType] the window's kind, for {@link usesStandout}; a night surface passes it
 * @returns {{mark: ?string, word: ?string, standout: boolean, text: string, spoken: string}} {@code text} is what is
 *   printed where there is room for one word, {@code spoken} what a screen reader hears
 */
export function ratingFace(rating, words, eventType) {
  if (!words) {
    return {
      mark: null, word: null, standout: false, text: `${rating}★`, spoken: rating === 1 ? '1 star' : `${rating} stars`,
    };
  }
  const word = verdictWord(rating);
  const standout = rating >= STANDOUT_RATING && usesStandout(eventType);
  return {
    mark: standout ? 'standout' : MARK_BY_WORD[word],
    word,
    standout,
    text: standout ? STANDOUT_WORD : word,
    spoken: standout ? `${word}, ${STANDOUT_WORD}` : word,
  };
}

/**
 * Whether the best place's word adds anything beside a row that already has a word: it must differ, or be a Standout.
 *
 * @param {number} bestRating the row's best rating
 * @param {?string} rowWord the word the row prints, if it prints one
 * @param {?string} [eventType] the window's kind
 * @returns {boolean}
 */
export function saysBest(bestRating, rowWord, eventType) {
  const { word, standout } = ratingFace(bestRating, true, eventType);
  return standout || word !== rowWord;
}

/** The floor "Worth it" stands for. Under it a place earns its place on its rating alone: a tide spares none. */
export const WORTH_IT_FLOOR = 4;

/**
 * A stored star floor as one of the three the filters offer (R11): 1-2 is Any, 3 is Maybe and up, 4-5 is Worth it.
 *
 * @param {number} floor a stored or requested minimum rating, 1 to 5
 * @returns {1|3|4}
 */
export function normaliseFloor(floor) {
  if (floor >= WORTH_IT_FLOOR) return WORTH_IT_FLOOR;
  return floor >= 3 ? 3 : 1;
}

/** The three floors, lowest first. */
export const FLOORS = Object.freeze([1, 3, WORTH_IT_FLOOR]);

const FLOOR_LABELS = Object.freeze({ 1: FLOOR_WORDS.ANY, 3: FLOOR_WORDS.MAYBE_UP, 4: FLOOR_WORDS.WORTH_IT });

/**
 * A floor's label: its words, or on a past window the stars the same stored floor stands for.
 *
 * @param {number} floor any stored floor
 * @param {boolean} words {@link speaksWords} of the window on screen
 * @returns {string}
 */
export function floorLabel(floor, words) {
  const normal = normaliseFloor(floor);
  return words ? FLOOR_LABELS[normal] : `${normal}★+`;
}
