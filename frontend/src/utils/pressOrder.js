/**
 * One order for what the reader does that the map must rank: a choice of an Ask pick, an Ask answer arriving, and a
 * press on a map door. "The latest press decides" is then a comparison, made when the map comes to apply it, however
 * long after the press that is (the map's chunk may still be loading).
 *
 * <p>Numbers only ever rise, and only their order means anything.
 */
let last = 0;

/** @returns {number} a number above every one given before */
export function nextPressOrder() {
  last += 1;
  return last;
}

/** A door's press, kept beside its handoff rather than in it: the handoff's shape is the map's contract. */
const presses = new WeakMap();

/**
 * Records that a handoff was made by a press, now.
 *
 * @param {object} handoff
 * @returns {object} the same handoff
 */
export function markPressed(handoff) {
  presses.set(handoff, nextPressOrder());
  return handoff;
}

/**
 * @param {?object} handoff
 * @returns {number} when its door was pressed, or 0 for no handoff and for one no press made (the rewind's seed)
 */
export function pressOrderOf(handoff) {
  return (handoff && presses.get(handoff)) || 0;
}
