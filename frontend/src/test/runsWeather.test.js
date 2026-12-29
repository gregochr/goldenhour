import { describe, it, expect } from 'vitest';
import {
  dayBreakdown, dayNotes, formatCalls, formatShare,
} from '../utils/runsWeather.js';
import { noCountDay, weatherDay } from './runsWeatherFixtures.js';

const NOTES = { isToday: false, dailyLimit: 10000 };

describe('formatCalls', () => {
  it.each([[9353, '9,353'], [10080.4, '10,080'], [0, '0'], [null, '—'], [undefined, '—']])('%s reads %s', (value, text) => {
    expect(formatCalls(value)).toBe(text);
  });
});

describe('formatShare', () => {
  it.each([[null, '—'], [0, '0%'], [0.004, 'under 1%'], [0.005, '1%'], [0.314, '31%'], [1, '100%']])('%s reads %s', (share, text) => {
    expect(formatShare(share)).toBe(text);
  });
});

describe('dayNotes', () => {
  it('says nothing for a full day within the limit', () => {
    expect(dayNotes(weatherDay('2026-12-28'), NOTES)).toEqual([]);
  });

  it('marks today, and the first day counted', () => {
    expect(dayNotes(weatherDay('2026-12-29', { partial: true }), { ...NOTES, isToday: true })).toEqual(['today, part day']);
    expect(dayNotes(weatherDay('2026-12-26', { partial: true }), NOTES)).toEqual(['first day counted, part day']);
  });

  it('gives the refusal on the UK clock, in summer an hour on', () => {
    const day = weatherDay('2026-06-20', { total: 10100, limitReachedAt: '2026-06-20T20:07:00Z' });
    expect(dayNotes(day, NOTES)).toEqual(['limit reached 21:07 UK time']);
  });

  it('says a day above the limit had no refusal, and not at the limit itself', () => {
    expect(dayNotes(weatherDay('2026-12-19', { total: 10001 }), NOTES)).toEqual(['above 10,000, no call refused']);
    expect(dayNotes(weatherDay('2026-12-19', { total: 10000 }), NOTES)).toEqual([]);
    expect(dayNotes(noCountDay('2026-12-19'), NOTES)).toEqual([]);
  });
});

describe('dayBreakdown', () => {
  it('names the groups that made calls', () => {
    const day = weatherDay('2026-12-28', {
      groups: { overnight: 2780, afternoon: 0, evening: 0, night_snow_wildlife: 0, other: 40 },
    });
    expect(dayBreakdown(day)).toBe('Overnight cycle 2,780 · Other 40');
  });

  it('is empty for a day with no count', () => {
    expect(dayBreakdown(noCountDay('2026-12-27'))).toBe('');
  });
});
