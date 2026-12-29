import { TIDE_STAND_DOWN_REASON } from './standDown.js';

/**
 * The Map tab's ruled-out ground (big-seas plan F3; stood-down-is-poor-plan.md): which places the weather ruled out
 * and the points that colour them at 1 star. Filters over served rows: nothing is rated or averaged here.
 */

/**
 * The places the weather ruled out: the window's stand-downs minus the tide ones
 * ({@code TIDE_MISALIGNED} is not "ruled out by the weather", owner Q2).
 *
 * @param {?Array<{reason: ?string}>} stood the window's {@code stood} list ({@code stoodPointsFor})
 * @returns {Array<object>} the weather stand-downs
 */
export function weatherStoodOf(stood) {
  return (Array.isArray(stood) ? stood : []).filter((p) => p.reason !== TIDE_STAND_DOWN_REASON);
}

/**
 * The ruled-out places a window's field blends at {@code STOOD_FIELD_SCORE}. Passed to the kernel as
 * {@code stoodField}; never merged into a point set.
 *
 * @param {?Array<{reason: ?string}>} stood the window's {@code stood} list
 * @returns {Array<object>} the weather stand-downs (a new array; the input is not mutated)
 */
export function stoodFieldPointsFor(stood) {
  return weatherStoodOf(stood);
}

/** The solar events a stand-down hatch is ever drawn for (never an astro or aurora night). */
const SOLAR_TARGETS = new Set(['SUNRISE', 'SUNSET']);

/**
 * The Plan tab's stood ground (big-seas plan F4): per window key ({@code date:targetType}), the
 * weather-stood places the thumbnails and the row map hatch. The same gates as the Map's
 * {@code standGround}: solar windows only, the evidence gate (some place rated or stood; NEVER
 * {@code bestRating}, because a whole-window stand-down has no rated place and is the window this
 * exists for), and {@code TIDE_MISALIGNED} left out. A window with nothing to hatch has no entry.
 *
 * <p>The caller withholds the whole call until {@code scoresLoaded}: an empty or failed scores
 * response yields no states at all, so this sees no evidence either.
 *
 * @param {?Map<string, {stood: Array<object>, states: Map<string, string>}>} windowStates
 *        {@code buildHeatWindowStates}' result
 * @returns {Map<string, Array<object>>} window key to its weather-stood places
 */
export function stoodPointSetsOf(windowStates) {
  const out = new Map();
  if (!(windowStates instanceof Map)) return out;
  for (const [key, entry] of windowStates) {
    const targetType = key.slice(key.indexOf(':') + 1);
    if (!SOLAR_TARGETS.has(targetType)) continue;
    if (!windowHasEvidence(entry?.states)) continue;
    const stood = weatherStoodOf(entry.stood);
    if (stood.length > 0) out.set(key, stood);
  }
  return out;
}

/**
 * Whether a window holds any evidence at all: at least one {@code rated} or {@code stood} place
 * (the {@code unratedPointsFor} test). The pane's own guard against a pending or failed scores
 * response is withholding a served window's states until {@code scoresLoaded} (then this sees no
 * entry at all); this is the second line, for a response that loaded but named no place either way.
 *
 * <p>An entry whose states are all unrated or not applicable yields nothing, so a stood list can
 * never draw on a window that is not evidenced.
 *
 * @param {?Map<string, string>} states the window's place states
 * @returns {boolean} true when some place is rated or stood
 */
export function windowHasEvidence(states) {
  if (!(states instanceof Map)) return false;
  for (const state of states.values()) {
    if (state === 'rated' || state === 'stood') return true;
  }
  return false;
}

/**
 * The Plan thumbnail's spoken clause for its stood-down ground (big-seas plan F4): "N locations stood
 * down by the weather", singular for one, and nothing at all for none.
 *
 * @param {number} count how many places the thumbnail hatches as stood down
 * @returns {string[]} one clause, or an empty list (so a caller can {@code concat} it)
 */
export function stoodPhrase(count) {
  if (!Number.isInteger(count) || count <= 0) return [];
  return [count === 1 ? '1 location ruled out by the weather' : `${count} locations ruled out by the weather`];
}
