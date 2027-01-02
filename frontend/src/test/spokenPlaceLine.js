/**
 * The card's place line prints "Best: Whitby" (or "Standout: Whitby") and is heard as "best place Whitby". This turns
 * the visible words into the heard ones for that one phrase, so a label-in-name check can still hold them to each
 * other. Any other text comes back untouched.
 *
 * @param {string} visible the row's visible text
 * @returns {string}
 */
export function spokenPlaceLine(visible) {
  return visible.replace(/^(best|standout):\s+(\S.*)$/i, (_all, lead, place) => `${lead} place ${place.trimEnd()}`);
}
