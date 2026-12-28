import { describe, it, expect, vi } from 'vitest';
import { gateSpotsByRating } from '../utils/ratingLens.js';

/**
 * The module is re-imported inside each table test so its module-level tables execute under that test (a
 * table built once at file load is attributed to no test by mutation testing).
 */
async function load() {
  vi.resetModules();
  return import('../utils/ratingLens.js');
}

describe('the floor table', () => {
  it('lists the three floors, loosest first, in words', async () => {
    const { RATING_FLOORS } = await load();
    expect(RATING_FLOORS).toEqual([
      { id: 'any', min: null, label: 'Any' },
      { id: '3', min: 3, label: 'Maybe and up' },
      { id: '4', min: 4, label: 'Worth it' },
    ]);
  });
});

describe('gateSpotsByRating — an unrated spot never passes a floor', () => {
  const spots = [
    { id: 'null', rating: null },
    { id: 'undef' },
    { id: 'zero', rating: 0 },
    { id: 'three', rating: 3 },
    { id: 'five', rating: 5 },
  ];

  it('drops null and missing ratings even against a floor of zero', () => {
    expect(gateSpotsByRating(spots, 0).map((s) => s.id)).toEqual(['zero', 'three', 'five']);
  });

  it('is inclusive at the floor', () => {
    expect(gateSpotsByRating(spots, 3).map((s) => s.id)).toEqual(['three', 'five']);
  });

  it('returns the input untouched for no floor', () => {
    expect(gateSpotsByRating(spots, null)).toBe(spots);
    expect(gateSpotsByRating(spots, undefined)).toBe(spots);
  });
});
