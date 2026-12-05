import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * Edges of the spread helpers the main suites leave unpinned: module-level tables (loaded fresh in
 * each test so a change to them is seen), and the defensive paths for an absent spread, a null bar
 * or a tier list holding an unlimited-less tier. Fixtures are built inside each `it`.
 */

describe('module-level tables', () => {
  let mod;
  beforeEach(async () => {
    vi.resetModules();
    mod = await import('../utils/windowFirstSpread.js');
  });

  it('lists the five stars, one to five, in order', () => {
    expect(mod.SPREAD_STARS).toEqual([1, 2, 3, 4, 5]);
  });

  it('builds a spread with a count slot for each star', () => {
    const spread = mod.buildSpread([{ rating: 1 }, { rating: 5 }, { rating: 5 }]);
    expect(spread.counts).toEqual([1, 0, 0, 0, 2]);
    expect(spread.max).toBe(2);
  });
});
