import { describe, expect, it } from 'vitest';
import { buildNightRegionBest, sortBestFirst } from '../utils/regionsJump.js';

describe('buildNightRegionBest', () => {
  it('skips a null or nameless catalogue entry and still groups the rest', () => {
    const spots = [null, { name: 'Bamburgh', regionName: null }, { name: 'Craster', regionName: 'Northumberland' }];
    const rows = [{ locationName: 'Craster', stars: 3 }, { locationName: 'Bamburgh', stars: 5 }];
    const best = buildNightRegionBest(rows, spots);
    expect([...best.keys()]).toEqual(['Northumberland']);
    expect(best.get('Northumberland')).toBe(3);
  });
});

describe('sortBestFirst', () => {
  const jump = (name) => ({ name, driveMinutes: null, beyondArea: false, bestRating: null });
  const panel = (name, extra) => ({
    name, tier: 'WORTH_IT', verdictLabel: 'Worth it', meanRating: 4, bestRating: 5,
    verdictEligible: true, placeCount: 4, atFourPlus: 2, ...extra,
  });

  it('keeps the served order as soon as any ranked region is shaped by the reader\'s picks', () => {
    const rows = [jump('A'), jump('B')];
    const ranked = sortBestFirst(rows, [
      panel('A', { shaped: true, hasPicks: true, meanRating: 3 }),
      panel('B', { meanRating: 5 }),
    ]);
    expect(ranked.map((r) => r.name)).toEqual(['A', 'B']);
  });

  it('ranks by the served mean when no ranked region is shaped', () => {
    const rows = [jump('A'), jump('B')];
    const ranked = sortBestFirst(rows, [panel('A', { meanRating: 3 }), panel('B', { meanRating: 5 })]);
    expect(ranked.map((r) => r.name)).toEqual(['B', 'A']);
  });
});
