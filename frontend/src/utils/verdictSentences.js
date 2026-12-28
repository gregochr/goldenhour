/**
 * The sentences built from the verdict words (docs/engineering/verdict-words-plan.md, R14) that only a lazy chunk carries.
 * The words themselves are in `verdictWords.js`, and the sentences a change of rating is told in, which the first load
 * needs as well, in `moveSentences.js`.
 */
import { VERDICT_WORDS } from './verdictWords.js';

const { WORTH_IT, MAYBE, STAND_DOWN } = VERDICT_WORDS;

/** The accessible name of the heat field's colour key. */
export const FIELD_KEY_LABEL = `Colour key: the field runs from ${STAND_DOWN} to ${WORTH_IT}`;

/** The same key on an aurora night, whose field is painted in the aurora ramp. */
export const AURORA_KEY_LABEL = `${FIELD_KEY_LABEL}, aurora rating`;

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

/** Why a night window has no word of its own, though each of its places has one. */
export const NO_NIGHT_VERDICT_SENTENCE = 'Each place is rated, but a night has no overall verdict and cannot be '
  + 'the week’s Best bet.';

/**
 * The tide given as the reason for a word it lowered (R6).
 *
 * @param {string} word the place's word
 * @param {string} skyWord the word its sky alone would have had
 */
export function tideCostSentence(word, skyWord) {
  return `${word} · ${skyWord} sky, tide badly timed`;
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

/** A one-star change of word a day or more old: "Maybe since yesterday, previously Worth it." */
export function movedSinceSentence(word, since, previous) {
  return `${word} since ${since}, previously ${previous}.`;
}

/** "Steady at “Worth it” since Thu." in parts, for a surface that draws the word apart from the sentence. */
export function steadyWordParts(word, since) {
  return { before: 'Steady at “', word, after: `” since ${since}.` };
}

/** "Steady at “Worth it” since Thu." */
export function steadyWordSentence(word, since) {
  const { before, after } = steadyWordParts(word, since);
  return `${before}${word}${after}`;
}
