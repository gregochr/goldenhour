/**
 * The overall verdict words and the sentences that type them, with the place card's sky and tide words
 * (docs/engineering/verdict-words-plan.md, R14), so that renaming a word is one edit here. The public guide repeats
 * the words; `landingGuideKeys.test.js` fails when the two differ.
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

/** The accessible name of the heat field's colour key. */
export const FIELD_KEY_LABEL = `Colour key: the field runs from ${STAND_DOWN} to ${WORTH_IT}`;

/** What the tide overlay's Auto mode waits for. */
export const TIDE_AUTO_HINT = `Auto: shown when the light is ${MAYBE} or better and the coast is in view.`;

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
export const NO_NIGHT_VERDICT_SENTENCE = `It has no ${WORTH_IT} / ${MAYBE} / ${STAND_DOWN} of its own and `
  + 'cannot be the week’s Best bet.';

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

/**
 * The tide given as the reason for a word it lowered (R6).
 *
 * @param {string} word the place's word
 * @param {string} skyWord the word its sky alone would have had
 */
export function tideCostSentence(word, skyWord) {
  return `${word} · ${skyWord} sky, tide badly timed`;
}

/** A change of one star is told gently (R8). */
function slightly(up) {
  return `${up ? 'improved' : 'slipped'} slightly`;
}

/** The place card's first line after a one-star change of word: "slipped slightly since last night". */
export function movedSlightlyLine(up, since) {
  return `${slightly(up)} since ${since}`;
}

/** The same change as "How it's changed" tells it: "Maybe, slipped slightly since last night." */
export function movedSlightlySentence(word, up, since) {
  return `${word}, ${movedSlightlyLine(up, since)}.`;
}

/** The place card's first line after a change of two stars or more: "Worth it until last night". */
export function wordUntilLine(word, when) {
  return `${word} until ${when}`;
}

/** "Down from Worth it to Poor last night.", for a change of two stars or more. */
export function movedFarSentence(up, from, to, day) {
  return `${up ? 'Up' : 'Down'} from ${from} to ${to} ${day}.`;
}

/** A Standout gained or lost while the word stays. */
export function standoutMovedSentence(word, gained) {
  return gained ? `${word}, now a ${STANDOUT_WORD}.` : `still ${word}, no longer a ${STANDOUT_WORD}.`;
}

/** A one-star change of word a day or more old: "Maybe since yesterday, previously Worth it." */
export function movedSinceSentence(word, since, previous) {
  return `${word} since ${since}, previously ${previous}.`;
}

/** "Steady at Worth it since Thu." */
export function steadyWordSentence(word, since) {
  return `Steady at ${word} since ${since}.`;
}
