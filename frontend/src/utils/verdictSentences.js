/**
 * The sentences built from the verdict words (docs/engineering/verdict-words-plan.md, R14): every one a lazy chunk can
 * carry. The words themselves are in `verdictWords.js`.
 */
import { VERDICT_WORDS } from './verdictWords.js';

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

/**
 * The first line after a slide of two stars or more made one star at a time: "down from Worth it since last night".
 * Not "Worth it until …", which would be false: another word came between.
 */
export function slideLine(up, from, since) {
  return `${up ? 'up' : 'down'} from ${from} since ${since}`;
}

/** The same slide as "How it's changed" tells it: "Poor, down from Worth it since last night." */
export function slideSentence(word, up, from, since) {
  return `${word}, ${slideLine(up, from, since)}.`;
}

/** The place card's first line after a change of two stars or more: "Worth it until last night". */
export function wordUntilLine(word, when) {
  return `${word} until ${when}`;
}

/** "Down from Worth it to Poor last night.", for a change of two stars or more. */
export function movedFarSentence(up, from, to, day) {
  return `${up ? 'Up' : 'Down'} from ${from} to ${to} ${day}.`;
}

/** A one-star change of word a day or more old: "Maybe since yesterday, previously Worth it." */
export function movedSinceSentence(word, since, previous) {
  return `${word} since ${since}, previously ${previous}.`;
}

/** "Steady at Worth it since Thu." */
export function steadyWordSentence(word, since) {
  return `Steady at ${word} since ${since}.`;
}
