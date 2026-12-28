/**
 * The overall verdict words and the sentences that type them (docs/engineering/verdict-words-plan.md, R14), so that
 * renaming a word is one edit here. The public guide repeats the words; `landingGuideKeys.test.js` fails when the
 * two differ.
 *
 * <p>Three sentences elsewhere take a word as a variable, so read them when renaming one:
 * `shapedWindowPanelNote` and `sharedNote` in `mapDrilldown.js`, and `beyondLeads` in `bestReachLine.js`.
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
