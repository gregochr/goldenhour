import { beforeEach, describe, expect, it, vi } from 'vitest';

// The type styles, lanes, chips and date formatters are built once at import time, so the module is loaded fresh in
// each test: they are only judged by a load that happens while the test runs.
let day;

beforeEach(async () => {
  vi.resetModules();
  day = await import('../utils/runsDay.js');
});

describe('runsDay tables', () => {
  it('styles every display type with its own swatch, fill and stroke', () => {
    expect(day.typeStyle('OVERNIGHT')).toStrictEqual({
      swatch: 'bg-run-overnight', fill: 'fill-run-overnight', stroke: 'stroke-run-overnight',
    });
    expect(day.typeStyle('AFTERNOON')).toStrictEqual({
      swatch: 'bg-run-afternoon', fill: 'fill-run-afternoon', stroke: 'stroke-run-afternoon',
    });
    expect(day.typeStyle('EVENING')).toStrictEqual({
      swatch: 'bg-run-evening', fill: 'fill-run-evening', stroke: 'stroke-run-evening',
    });
    expect(day.typeStyle('ASK_READY')).toStrictEqual({
      swatch: 'bg-run-ask', fill: 'fill-run-ask', stroke: 'stroke-run-ask',
    });
    expect(day.typeStyle('BRIEFING')).toStrictEqual({
      swatch: 'bg-run-briefing', fill: 'fill-run-briefing', stroke: 'stroke-run-briefing',
    });
    expect(day.typeStyle('SKY_EVAL')).toStrictEqual({
      swatch: 'bg-run-sky', fill: 'fill-run-sky', stroke: 'stroke-run-sky',
    });
    expect(day.typeStyle('OTHER')).toStrictEqual({
      swatch: 'bg-run-other', fill: 'fill-run-other', stroke: 'stroke-run-other',
    });
    expect(day.typeStyle('SOMETHING_NEW')).toBe(day.typeStyle('OTHER'));
  });

  it('draws five lanes, cycles first and other jobs last, and puts the three cycle types in the first', () => {
    expect(day.LANES).toStrictEqual([
      { key: 'CYCLES', label: 'Cycles' },
      { key: 'ASK_READY', label: 'Ask ready answers' },
      { key: 'BRIEFING', label: 'Daily briefing' },
      { key: 'SKY_EVAL', label: 'Sky eval' },
      { key: 'OTHER', label: 'Other jobs' },
    ]);
    expect(['OVERNIGHT', 'AFTERNOON', 'EVENING'].map(day.laneOf)).toEqual([0, 0, 0]);
    expect(['ASK_READY', 'BRIEFING', 'SKY_EVAL', 'OTHER', 'UNHEARD_OF'].map(day.laneOf)).toEqual([1, 2, 3, 4, 4]);
  });

  it('offers the filter chips in order with the hash key, the served count key and the words', () => {
    expect(day.FILTER_CHIPS).toStrictEqual([
      { key: 'all', countKey: 'ALL', label: 'All' },
      { key: 'cycles', countKey: 'CYCLES', label: 'Cycles' },
      { key: 'ask_ready', countKey: 'ASK_READY', label: 'Ask ready answers' },
      { key: 'briefing', countKey: 'BRIEFING', label: 'Briefing' },
      { key: 'sky_eval', countKey: 'SKY_EVAL', label: 'Sky eval' },
      { key: 'other', countKey: 'OTHER', label: 'Other' },
    ]);
  });

  it('names an earlier day by its full weekday beside the day and month', () => {
    const now = new Date('2026-11-04T12:00:00Z');
    expect(day.dayButtonParts('2026-11-01', '2026-11-04', now)).toStrictEqual({ word: 'Sunday', date: '1 Nov' });
    expect(day.dayButtonParts('2026-11-02', '2026-11-04', now).word).toBe('Monday');
  });

  it('reads a fact clock to the second on the UK clock, in summer time as well', () => {
    expect(day.formatClockSecondsUk('2026-11-02T02:56:42Z')).toBe('02:56:42');
    expect(day.formatClockSecondsUk('2026-07-01T22:05:09Z')).toBe('23:05:09');
    expect(day.formatClockSecondsUk(null)).toBe('');
  });
});
