/**
 * What a weather stand-down means on screen: which score rows count, the rank a ruled-out place filters and sorts by,
 * the face it wears, and the sentence that explains it (stood-down-is-poor-plan.md).
 */
import { VERDICT_WORDS } from './verdictWords.js';

/** The one served reason that is not a weather stand-down: the tide, not the weather, ruled the place out. */
export const TIDE_STAND_DOWN_REASON = 'TIDE_MISALIGNED';

/**
 * Whether a SCORE row says the weather check ruled the place out, so that Claude was never asked: a
 * {@code STAND_DOWN} row with no rating and a reason other than the tide's (stood-down-is-poor-plan.md P2). Only then
 * does the place read "Poor". A briefing slot's {@code STAND_DOWN} alone never counts: the slot stands a coastal
 * place down for the tide under a clear sky, and "Poor" there would be false.
 *
 * @param {?{displayVerdict: ?string, rating: ?number, triageReason: ?string}} score a score-row entry, its reason
 *        normalised
 * @returns {boolean}
 */
export function isRuledOut(score) {
  return score?.displayVerdict === 'STAND_DOWN' && score.rating == null
    && score.triageReason != null && score.triageReason !== TIDE_STAND_DOWN_REASON;
}

/**
 * The rank a ruled-out place filters and sorts by: with the Poor places. It is a rank only, never a rating: nothing
 * shows, counts, averages or medals it.
 */
export const RULED_OUT_RANK = 1;

/**
 * The one number the rating filter and every best-first order read for a place: its rating, else, where the weather
 * ruled it out, {@link RULED_OUT_RANK}, else null (not rated).
 *
 * @param {?number} rating the place's rating for the window
 * @param {?boolean} ruledOut whether the weather ruled it out
 * @returns {?number}
 */
export function filterRankOf(rating, ruledOut) {
  if (Number.isFinite(rating)) return rating;
  return ruledOut ? RULED_OUT_RANK : null;
}

/** The face of a ruled-out place: the mark and word of a rated Poor, and never a star. */
export const RULED_OUT_FACE = Object.freeze({ mark: 'poor', word: VERDICT_WORDS.STAND_DOWN });

/** A score row's weather stand-down: a non-blank {@code triageReason}, served as a string or an object. */
export function hasTriageReason(row) {
  const reason = row.triageReason;
  if (reason == null) return false;
  return typeof reason === 'string' ? reason.trim() !== '' : true;
}

/**
 * The stand-down reason a row carries, normalised the way {@link hasTriageReason} reads it: a
 * string trimmed, or an object's {@code name} / {@code reason} field. A reason that is present but
 * unreadable (an object with neither) is {@code GENERIC}, the served enum's own catch-all, so a
 * stood place never loses its reason to a shape. Null when the row is not a stand-down at all.
 *
 * @param {object} row a score row
 * @returns {?string} the reason (e.g. {@code HIGH_CLOUD}), or null
 */
export function triageReasonOf(row) {
  if (!hasTriageReason(row)) return null;
  const raw = row.triageReason;
  if (typeof raw === 'string') return raw.trim();
  const named = raw.name ?? raw.reason;
  return typeof named === 'string' && named.trim() !== '' ? named.trim() : 'GENERIC';
}

/** The sentence under a ruled-out place's "Poor", by served reason (near-term-cloud-line-plan.md §2, owner-approved). */
const STAND_DOWN_SENTENCE = Object.freeze({
  HIGH_CLOUD: 'Low cloud is forecast where the sun meets the horizon, so its light is unlikely to get through.',
  PRECIPITATION: 'Rain is forecast around this time.',
  LOW_VISIBILITY: 'Fog or thick haze is forecast, so there may be little to see.',
});

/**
 * Why the weather check ruled a place out, in one plain sentence, or null for {@code GENERIC}, {@code TIDE_MISALIGNED}, a missing or an
 * unknown reason. Whether the sentence may be shown at all is the caller's question.
 *
 * <p>Licensed client derivation: a lexical map over a served reason, the place card's sentence in
 * {@code docs/engineering/reference/architecture-decisions.md}.
 *
 * @param {?string} reason the place's served {@code triageReason}, normalised
 * @returns {?string}
 */
export function standDownSentence(reason) {
  return reason != null && Object.hasOwn(STAND_DOWN_SENTENCE, reason) ? STAND_DOWN_SENTENCE[reason] : null;
}
