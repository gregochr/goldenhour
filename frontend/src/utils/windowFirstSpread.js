import { RAMP_MAX, RAMP_MIN } from './scoreRamp.js';

/**
 * The spread of ratings across a window's reach-gated pool: {@link buildSpread} counts it, {@link hasSpreadSample}
 * says whether the rated part is big enough to call a sample.
 *
 * <p>The Plan card no longer draws any of it (strip-back-plan.md SB1, 2026-12-02): the histogram, its counts and the
 * `N/M rated` note left with the card's spread row. What stays is the pair the Map still reads for its `· N rated`
 * ({@code mapThinSample.js}) and the Best row's "nothing rated" tests ({@code bestReachLine}).
 *
 * <p>A lone rated location in a large pool is not a distribution, so the gate asks for both an absolute floor and a
 * coverage floor: either alone is gameable (five headline picks out of two hundred; three of a pool of six).
 */

/** The bands, lowest first — the ramp's own domain, so a re-based ramp cannot silently widen this. */
export const SPREAD_STARS = Array.from(
  { length: RAMP_MAX - RAMP_MIN + 1 }, (_, i) => RAMP_MIN + i,
);

/**
 * The absolute floor on the minimum-sample rule — see the class comment. Below this many rated
 * places, no count of bands is a distribution yet, however large the pool behind it.
 */
export const SPREAD_MIN_RATED_COUNT = 5;
/**
 * The coverage floor on the minimum-sample rule — see the class comment, and {@link
 * hasSpreadSample}, which reads this constant directly (`rated >= total * SPREAD_MIN_RATED_COVERAGE`)
 * rather than a hand-written fraction, so retuning this value actually changes the gate.
 *
 * <p>This is the same "half the roster" line `ConfidenceDeriver` already draws on the backend
 * (fewer than half the roster scored downgrades confidence one band) — not imported from there
 * (this module reaches for nothing server-side), but the identical answer to the identical
 * question — is this sample big enough to trust — asked of the client's own reach-gated pool. The
 * two gates measure different populations (this one the reach-gated pool a single reader sees;
 * the backend one the whole region's roster) and can disagree on the same card.
 */
export const SPREAD_MIN_RATED_COVERAGE = 0.5;

/** A rating this histogram will count: an integer inside the ramp's own domain. */
function countable(rating) {
  return Number.isInteger(rating) && rating >= RAMP_MIN && rating <= RAMP_MAX;
}

/**
 * Counts one window's pool into star bands.
 *
 * @param {Array<{rating: ?number}>} pool the card's reach-gated, pre-floor spot pool
 * @returns {{total: number, rated: number, unrated: number, counts: number[], max: number}}
 *          the pool size, how many carried a rating, the remainder, the per-band counts (index 0 is
 *          {@link RAMP_MIN}) and the tallest band
 */
export function buildSpread(pool) {
  const counts = SPREAD_STARS.map(() => 0);
  let rated = 0;
  for (const spot of Array.isArray(pool) ? pool : []) {
    const rating = spot?.rating;
    if (!countable(rating)) continue;
    counts[rating - RAMP_MIN] += 1;
    rated += 1;
  }
  const total = Array.isArray(pool) ? pool.length : 0;
  return {
    total, rated, unrated: total - rated, counts, max: Math.max(...counts),
  };
}

/**
 * Whether the pool's rated sample is big enough to draw as a distribution at all.
 *
 * <p>Both floors must hold. The absolute one ({@link SPREAD_MIN_RATED_COUNT}) alone would be
 * cleared by five force-evaluated headline picks out of a two-hundred-strong pool; the coverage
 * one ({@link SPREAD_MIN_RATED_COVERAGE}) alone would be cleared by three of a pool of six. Either
 * ALONE is gameable — see the class comment for the production numbers that motivated both.
 *
 * @param {object} spread the result of {@link buildSpread}
 * @returns {boolean} true when the sample clears both floors
 */
export function hasSpreadSample(spread) {
  const rated = spread?.rated ?? 0;
  const total = spread?.total ?? 0;
  return rated >= SPREAD_MIN_RATED_COUNT && rated >= total * SPREAD_MIN_RATED_COVERAGE;
}
