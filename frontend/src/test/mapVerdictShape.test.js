import { describe, it, expect } from 'vitest';
import { keyOf, windowVerdict } from '../utils/mapVerdict.js';

/** The window verdict compared whole: which record leads, what counts as sharing and the key that must be absent. */
const DATE = '2026-10-23';
const record = (regionName, extra = {}) => ({
  regionName, displayVerdict: 'MAYBE', meanRating: 3, sampleSufficient: true, scoredLocationCount: 4, ...extra,
});
const indexOf = (records) => new Map(records.map((r) => [keyOf(DATE, 'SUNSET', r.regionName), r]));
const ask = (records, extra = {}) => windowVerdict({
  index: indexOf(records), date: DATE, targetType: 'SUNSET', regionsInScope: records.map((r) => r.regionName), ...extra,
});

describe('windowVerdict: whole answers', () => {
  it('names the best mean, counts the others and omits scope', () => {
    const out = ask([record('A'), record('B', { meanRating: 4 }), record('C', { displayVerdict: 'WORTH_IT' })]);
    expect(out).toStrictEqual({
      tier: 'MAYBE', regionName: 'B', sharingCount: 1, allInScope: false, scopedRegionCount: 3,
    });
    expect(Object.keys(out)).toEqual(['tier', 'regionName', 'sharingCount', 'allInScope', 'scopedRegionCount']);
  });

  it('breaks a tie on mean by name', () => {
    expect(ask([record('B'), record('A')]).regionName).toBe('A');
  });

  it('adds the scope tier last when given', () => {
    const out = ask([record('A'), record('B')], { scopeTierMinutes: 45 });
    expect(out).toStrictEqual({
      tier: 'MAYBE', regionName: 'A', sharingCount: 1, allInScope: true, scopedRegionCount: 2,
      scope: { tierMinutes: 45 },
    });
    expect(Object.keys(out).at(-1)).toBe('scope');
  });

  it('takes the served order only when every record is ranked', () => {
    const ranked = [record('A', { meanRating: 5, reachRank: 2 }), record('B', { reachRank: 1 })];
    expect(ask(ranked).regionName).toBe('B');
    expect(ask([...ranked, record('C')]).regionName).toBe('A');
  });

  it('lets the shaped lead win over the mean, by the window key', () => {
    const records = [record('A', { meanRating: 5 }), record('B')];
    expect(ask(records, { shapedLeads: new Map([[`${DATE}|SUNSET`, 'B']]) }).regionName).toBe('B');
    expect(ask(records, { shapedLeads: new Map() }).regionName).toBe('A');
  });

  it('is null with nothing to lead, and counts a missing region in the denominator', () => {
    expect(ask([record('A', { meanRating: null })])).toBeNull();
    expect(windowVerdict({ index: new Map(), date: DATE, targetType: 'SUNSET', regionsInScope: ['A'] })).toBeNull();
    const out = windowVerdict({
      index: indexOf([record('A')]), date: DATE, targetType: 'SUNSET', regionsInScope: ['A', 'Z', 'A'],
    });
    expect([out.allInScope, out.scopedRegionCount, out.sharingCount]).toStrictEqual([false, 2, 0]);
  });
});
