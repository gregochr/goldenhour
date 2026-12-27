import { beforeEach, describe, expect, it, vi } from 'vitest';

// The reach tiers are built once at import time, so the module is loaded fresh in each test: they are only judged by a
// load that happens while the test runs.
let reach;

beforeEach(async () => {
  vi.resetModules();
  reach = await import('../utils/reachLens.js');
});

describe('REACH_TIERS', () => {
  it('is three timed tiers and then Any, which gates nothing and has no compact label', () => {
    expect(reach.REACH_TIERS).toHaveLength(4);
    expect(reach.REACH_TIERS.map((t) => t.limitMinutes)).toEqual([45, 90, 150, null]);
    expect(reach.REACH_TIERS.map((t) => t.id)).toEqual(['45', '90', '150', reach.ANY_TIER_ID]);
    expect(reach.REACH_TIERS[3]).toStrictEqual({
      id: reach.ANY_TIER_ID, limitMinutes: null, label: 'Any', shortLabel: null,
    });
  });

  it('derives each timed tier\'s words from its limit', () => {
    for (const tier of reach.REACH_TIERS.slice(0, 3)) {
      expect(Object.keys(tier)).toEqual(['id', 'limitMinutes', 'label', 'shortLabel']);
      expect(tier.label).toEqual(expect.any(String));
      expect(tier.label).not.toBe('');
      expect(tier.shortLabel).toEqual(expect.any(String));
    }
    expect(reach.REACH_TIERS[0].shortLabel).toBe('45m');
    expect(reach.REACH_TIERS[1].shortLabel).toBe('1h30');
  });

  it('defaults a weekday to the tightest tier and a weekend to the third', () => {
    expect(reach.WEEKDAY_TIER_ID).toBe('45');
    expect(reach.WEEKEND_TIER_ID).toBe('150');
  });
});
