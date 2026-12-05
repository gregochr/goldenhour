import { describe, expect, it } from 'vitest';
import {
  allTimeBody, bucketSeries, compactTokens, costSelection, testingSeries,
} from '../utils/runsCost.js';

describe('allTimeBody', () => {
  const data = (types) => ({
    totals: { perDayLast: 2.5 },
    rangeDays: 90,
    types,
  });

  it('bolds the a-day figure, the number of days and the biggest type, and leaves the words plain', () => {
    expect(allTimeBody(data([{ label: 'Overnight cycle', lastGbp: 12.5 }]))).toEqual([
      { text: '£2.50', bold: true },
      { text: ' a day on average over ' },
      { text: '90 days', bold: true },
      { text: '.' },
      { text: ' ' },
      { text: 'Overnight cycle', bold: true },
      { text: ' is the biggest, at £12.50.' },
    ]);
  });

  it('names no biggest type when the top one has spent nothing, or when there are none', () => {
    expect(allTimeBody(data([{ label: 'Other', lastGbp: 0 }]))).toHaveLength(4);
    expect(allTimeBody(data([]))).toHaveLength(4);
  });
});

describe('costSelection', () => {
  it('keeps the members the chart can draw, in canonical type order, and drops the rest', () => {
    expect(costSelection('EVENING,bogus,ask_ready')).toEqual(['EVENING', 'ASK_READY']);
  });

  it('is empty for no value', () => {
    expect(costSelection(null)).toEqual([]);
  });
});

describe('bucketSeries', () => {
  it('returns a series that exactly fits as the very same array', () => {
    const values = [1, 2, 3];
    expect(bucketSeries(values, 3)).toBe(values);
  });

  it('sums a longer series into equal buckets with no empty bucket at the end', () => {
    expect(bucketSeries([1, 2, 3, 4, 5, 6], 3)).toEqual([3, 7, 11]);
    expect(bucketSeries([1, 2, 3, 4, 5], 2)).toEqual([6, 9]);
  });
});

describe('compactTokens', () => {
  it('writes exactly a million as 1.0M and exactly a thousand as 1k', () => {
    expect(compactTokens(1_000_000)).toBe('1.0M');
    expect(compactTokens(1000)).toBe('1k');
    expect(compactTokens(999)).toBe('999');
  });
});

describe('testingSeries', () => {
  it('counts a testing day with no per-suite figures as zero', () => {
    const data = {
      days: [{ date: '2026-11-01' }, { date: '2026-11-02' }],
      testing: { days: [{ date: '2026-11-01' }, { date: '2026-11-02', byType: { SKY: 1.5 } }] },
    };
    expect(testingSeries(data, 'SKY')).toEqual([0, 1.5]);
  });
});
