/**
 * The card's place line prints "Best: Whitby 4★" (or "Standout: Whitby 5★") and is heard as "best place Whitby, 4
 * stars": the star glyph is said as a word and "place" tells a place's stars from an area's verdict word. This turns
 * the visible words into the heard ones for that one phrase, so a label-in-name check can still hold them to each
 * other. Any other text comes back untouched.
 *
 * @param {string} visible the row's visible text
 * @returns {string}
 */
export function spokenPlaceLine(visible) {
  return visible.replace(
    /^(best|standout):\s+(\S.*)\s(\d)★$/i,
    (_all, lead, place, stars) => `${lead} place ${place.trimEnd()}, ${stars} ${stars === '1' ? 'star' : 'stars'}`,
  );
}
