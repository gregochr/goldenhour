/**
 * Which colour ramp a window's marks are drawn on (docs/engineering/night-words-plan.md N2): an aurora night has its own
 * ramp, every other window the theme's score ramp. A separate module so that `scoreRamp.js` stays the one score ramp
 * and `auroraRamp.js` an event-type override of it. A mark's colour is read through here; the field, the legend's
 * gradient and the card's pill are not marks and choose for themselves.
 */
import { AURORA_RAMP } from './auroraRamp.js';
import { NIGHT_TYPE } from './askNights.js';
import { rampFor } from './scoreRamp.js';

/**
 * The ramp a window of this kind colours its marks from. Only `hex` and `rgb` are common to both, so a mark reads
 * `hex`. Both answers are the same object on every call, so it is safe in a dependency list.
 *
 * @param {?string} eventType {@code SUNRISE}, {@code SUNSET}, {@code ASTRO}, {@code AURORA} or high water
 * @param {'dark'|'light'} theme the theme the mark is drawn under
 * @returns {{hex: Function, rgb: Function}} the ramp
 */
export function rampForKind(eventType, theme) {
  return eventType === NIGHT_TYPE.AURORA ? AURORA_RAMP : rampFor(theme);
}
