import { describe, it, expect } from 'vitest';
import { buildSpread, hasSpreadSample } from '../utils/windowFirstSpread.js';

describe('windowFirstSpread with absent spread or pool', () => {
  it('buildSpread of a non-array is an empty spread', () => {
    expect(buildSpread(null)).toEqual({ total: 0, rated: 0, unrated: 0, counts: [0, 0, 0, 0, 0], max: 0 });
    expect(buildSpread([null, { rating: 3 }]).counts).toEqual([0, 0, 1, 0, 0]);
  });

  it('hasSpreadSample is false for no spread, or one with no fields', () => {
    expect(hasSpreadSample(undefined)).toBe(false);
    expect(hasSpreadSample(null)).toBe(false);
    expect(hasSpreadSample({})).toBe(false);
  });
});
