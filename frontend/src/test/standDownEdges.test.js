import { describe, it, expect } from 'vitest';
import { filterRankOf, isRuledOut, RULED_OUT_FACE, RULED_OUT_RANK } from '../utils/standDown.js';

/**
 * The one rank the rating filter and the Poor-places sort read, and the one face a ruled-out place wears
 * (stood-down-is-poor-plan.md §3 C2). A ruled-out place ranks as the lowest Poor score; it never has a rating.
 */
describe('filterRankOf', () => {
  it('is the rating when there is one, ruled out or not', () => {
    expect(filterRankOf(4, false)).toBe(4);
    expect(filterRankOf(2, true)).toBe(2);
    expect(filterRankOf(0, true)).toBe(0);
  });

  it('is the lowest Poor rank for a ruled-out place with no rating', () => {
    expect(RULED_OUT_RANK).toBe(1);
    expect(filterRankOf(null, true)).toBe(1);
    expect(filterRankOf(undefined, true)).toBe(1);
    expect(filterRankOf(NaN, true)).toBe(1);
  });

  it('is null for a place with no rating that the weather did not rule out', () => {
    expect(filterRankOf(null, false)).toBeNull();
    expect(filterRankOf(undefined, undefined)).toBeNull();
  });
});

describe('RULED_OUT_FACE and isRuledOut', () => {
  it('wears the Poor mark and the word Poor, and is frozen', () => {
    expect(RULED_OUT_FACE).toEqual({ mark: 'poor', word: 'Poor' });
    expect(Object.isFrozen(RULED_OUT_FACE)).toBe(true);
  });

  it('a tide-only stand-down, or a rated row, is not ruled out', () => {
    expect(isRuledOut({ displayVerdict: 'STAND_DOWN', triageReason: 'TIDE_MISALIGNED' })).toBe(false);
    expect(isRuledOut({ displayVerdict: 'STAND_DOWN', triageReason: 'HIGH_CLOUD', rating: 3 })).toBe(false);
    expect(isRuledOut({ displayVerdict: 'STAND_DOWN', triageReason: 'HIGH_CLOUD' })).toBe(true);
  });
});
