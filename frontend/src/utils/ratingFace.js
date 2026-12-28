/**
 * How one rating is shown (docs/engineering/verdict-words-plan.md, phase 3): sunrise and sunset speak a word; an
 * aurora or astro night, and a window that has passed, keep the number of stars (R12, R13). A surface that can show
 * either scale asks here which one, so the two cannot mix on one screen; a sentence that is only ever told in stars
 * writes its own.
 */
import { isNightType } from './askNights.js';
import { verdictWord } from './verdictWord.js';
import { FLOOR_WORDS, STANDOUT_WORD, VERDICT_WORDS } from './verdictWords.js';

/** The one rating that is Standout as well as Worth it (R2). */
const STANDOUT_RATING = 5;

/** The shape each word is drawn as ({@code VerdictMark}). */
const MARK_BY_WORD = Object.freeze({
  [VERDICT_WORDS.WORTH_IT]: 'worth-it',
  [VERDICT_WORDS.MAYBE]: 'maybe',
  [VERDICT_WORDS.STAND_DOWN]: 'poor',
});

/** The four marks in the order a key lists them, best first, each with a rating that wears it. */
export const MARK_KEY = Object.freeze([
  { rating: 5, label: STANDOUT_WORD },
  { rating: 4, label: VERDICT_WORDS.WORTH_IT },
  { rating: 3, label: VERDICT_WORDS.MAYBE },
  { rating: 2, label: VERDICT_WORDS.STAND_DOWN },
]);

/**
 * Whether a window's ratings are told in words.
 *
 * @param {object} window
 * @param {?string} window.eventType {@code SUNRISE}, {@code SUNSET}, {@code ASTRO}, {@code AURORA} or high water
 * @param {boolean} [window.past] whether it has passed
 * @returns {boolean}
 */
export function speaksWords({ eventType, past }) {
  return !past && !isNightType(eventType);
}

/**
 * One rating, ready to draw and to speak.
 *
 * @param {number} rating 1 to 5
 * @param {boolean} words {@link speaksWords} of the window it belongs to
 * @returns {{mark: ?string, word: ?string, standout: boolean, text: string, spoken: string}} {@code text} is what is
 *   printed where there is room for one word, {@code spoken} what a screen reader hears
 */
export function ratingFace(rating, words) {
  if (!words) {
    return {
      mark: null, word: null, standout: false, text: `${rating}★`, spoken: rating === 1 ? '1 star' : `${rating} stars`,
    };
  }
  const word = verdictWord(rating);
  const standout = rating >= STANDOUT_RATING;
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
 * @returns {boolean}
 */
export function saysBest(bestRating, rowWord) {
  const { word, standout } = ratingFace(bestRating, true);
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
 * A floor's label: its words, or on a night and a past window the stars the same stored floor stands for.
 *
 * @param {number} floor any stored floor
 * @param {boolean} words {@link speaksWords} of the window on screen
 * @returns {string}
 */
export function floorLabel(floor, words) {
  const normal = normaliseFloor(floor);
  return words ? FLOOR_LABELS[normal] : `${normal}★+`;
}
