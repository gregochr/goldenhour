import { describe, it, expect } from 'vitest';
import {
  SPREAD_MIN_RATED_COUNT, SPREAD_STARS, buildSpread, hasSpreadSample,
} from '../utils/windowFirstSpread.js';

/**
 * What is left of the spread module after the card's spread row was deleted (strip-back-plan.md SB1): counting a
 * reach pool into star bands, and the minimum-sample gate the Map's `· N rated` and the Best row's tests still use.
 * Every rated spot lands in exactly one band and every unrated one in none; the leading total is the POOL's size.
 */

/** A pool entry, as `buildWindowSpots` shapes the two fields this module reads. */
function spot(rating, driveMinutes = 30, locationName = 'Somewhere') {
  return { locationName, rating, driveMinutes };
}

/**
 * A pool big enough to clear the minimum-sample gate ({@link hasSpreadSample}: rated ≥ 5 AND
 * rated·2 ≥ total), for the tests below that are about the BARS-mode tooltip rather than about the
 * gate itself. `n` unrated spots appended keep the remainder testable without dropping below the
 * gate — five rated is already at the absolute floor, so an unrated appendage never has to compete
 * with it for the coverage floor as long as `n <= 5`.
 */
function ratedPool(ratings, unrated = 0) {
  return [
    ...ratings.map((rating) => spot(rating)),
    ...Array.from({ length: unrated }, () => spot(null)),
  ];
}

describe('buildSpread — counting the pool into bands', () => {
  it('counts five bands, one per star of the ramp', () => {
    expect(SPREAD_STARS).toEqual([1, 2, 3, 4, 5]);
  });

  it('puts each rating in its own band and nowhere else', () => {
    const { counts } = buildSpread([spot(1), spot(3), spot(3), spot(5)]);
    expect(counts).toEqual([1, 0, 2, 0, 1]);
  });

  it('counts an unrated spot in the total and in no band', () => {
    // The ordinary far-horizon state, not an edge case: T+4 is never evaluated at all.
    const spread = buildSpread([spot(4), spot(null), spot(null)]);
    expect(spread.total).toBe(3);
    expect(spread.rated).toBe(1);
    expect(spread.unrated).toBe(2);
    expect(spread.counts).toEqual([0, 0, 0, 1, 0]);
  });

  it('counts nothing for a rating outside the ramp\'s own domain', () => {
    // 0 and 6 are the boundary either side. `rampHex` CLAMPS rather than throwing, so an unbounded
    // count would paint a bar at the ramp's end for a value the ratings vocabulary has no word for.
    const spread = buildSpread([spot(0), spot(6), spot(2.5), spot(2)]);
    expect(spread.counts).toEqual([0, 1, 0, 0, 0]);
    expect(spread.rated).toBe(1);
    expect(spread.unrated).toBe(3);
  });

  it('answers an empty spread for an empty pool', () => {
    const spread = buildSpread([]);
    expect(spread).toEqual({
      total: 0, rated: 0, unrated: 0, counts: [0, 0, 0, 0, 0], max: 0,
    });
  });

  it('answers an empty spread for a null pool rather than throwing', () => {
    expect(buildSpread(null).total).toBe(0);
  });

  it('reports the tallest band, which is what the bars are scaled against', () => {
    expect(buildSpread([spot(5), spot(5), spot(5), spot(3)]).max).toBe(3);
  });
});


describe('hasSpreadSample — the minimum-sample gate (2026-09-29)', () => {
  it('requires the absolute floor: 4 rated fails even with the whole pool rated', () => {
    const spread = buildSpread(ratedPool([5, 5, 5, 5]));
    expect(spread.rated).toBe(SPREAD_MIN_RATED_COUNT - 1);
    expect(hasSpreadSample(spread)).toBe(false);
  });

  it('passes at exactly the absolute floor, with coverage to spare', () => {
    const spread = buildSpread(ratedPool([5, 5, 5, 5, 5]));
    expect(spread.rated).toBe(SPREAD_MIN_RATED_COUNT);
    expect(hasSpreadSample(spread)).toBe(true);
  });

  it('requires the coverage floor: 5 of 11 fails just short of half', () => {
    const spread = buildSpread(ratedPool([5, 5, 5, 5, 5], 6));
    expect(spread.total).toBe(11);
    expect(hasSpreadSample(spread)).toBe(false);
  });

  it('passes at EXACTLY half the pool: the boundary is inclusive', () => {
    const spread = buildSpread(ratedPool([5, 5, 5, 5, 5], 5));
    expect(spread.total).toBe(10);
    expect(hasSpreadSample(spread)).toBe(true);
  });

  it('is false for a pool with nothing rated', () => {
    expect(hasSpreadSample(buildSpread([spot(null), spot(null)]))).toBe(false);
  });

  it('does not count an unusable rating (4.5) toward the gate, and it can push a card below it', () => {
    const stillPasses = buildSpread([spot(5), spot(5), spot(5), spot(5), spot(5), spot(4.5)]);
    expect(stillPasses.rated).toBe(5);
    expect(hasSpreadSample(stillPasses)).toBe(true);

    const fails = buildSpread([spot(5), spot(5), spot(5), spot(5), spot(4.5)]);
    expect(fails.rated).toBe(4);
    expect(hasSpreadSample(fails)).toBe(false);
  });

  it('lists the five stars, one to five', () => {
    expect(SPREAD_STARS).toEqual([1, 2, 3, 4, 5]);
  });
});
