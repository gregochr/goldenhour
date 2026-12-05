import { describe, expect, it } from 'vitest';
import {
  bigSeasEndInstants,
  byCodeUnit,
  earliestAfter,
  foldPastDay,
  foldPastRow,
  indexHighWaterDays,
  indexPastWindows,
  indexServedSolar,
  makeLendFor,
  pastDayEntries,
  pastWindowFlipInstants,
  pastWindowKeys,
  servedSolarKeys,
  sortPastWindows,
  tideFlipInstants,
} from '../utils/mapEventSteps.js';

const NOW = new Date('2026-12-05T10:00:00Z');
const HOUR = 3600000;

describe('indexPastWindows', () => {
  it('keys each window by "date:targetType"', () => {
    const a = { date: '2026-12-04', targetType: 'SUNRISE' };
    const b = { date: '2026-12-04', targetType: 'SUNSET' };
    const out = indexPastWindows([a, b]);
    expect(Array.from(out.keys())).toEqual(['2026-12-04:SUNRISE', '2026-12-04:SUNSET']);
    expect(out.get('2026-12-04:SUNRISE')).toBe(a);
    expect(out.get('2026-12-04:SUNSET')).toBe(b);
  });

  it('skips a window with no date, no targetType, or no object at all', () => {
    const ok = { date: '2026-12-04', targetType: 'SUNSET' };
    const out = indexPastWindows([null, {}, { date: '2026-12-04' }, { targetType: 'SUNSET' }, ok]);
    expect(Array.from(out.keys())).toEqual(['2026-12-04:SUNSET']);
  });

  it('lets a later window of the same key replace an earlier one', () => {
    const first = { date: '2026-12-04', targetType: 'SUNSET', earliestEventTime: 'a' };
    const second = { date: '2026-12-04', targetType: 'SUNSET', earliestEventTime: 'b' };
    expect(indexPastWindows([first, second]).get('2026-12-04:SUNSET')).toBe(second);
  });

  it('reads anything that is not an array as no windows', () => {
    expect(indexPastWindows(null).size).toBe(0);
    expect(indexPastWindows(undefined).size).toBe(0);
    expect(indexPastWindows({ date: '2026-12-04', targetType: 'SUNSET' }).size).toBe(0);
  });
});

describe('indexServedSolar', () => {
  it('groups served windows by date, then by targetType', () => {
    const rise = { date: '2026-12-05', targetType: 'SUNRISE' };
    const set = { date: '2026-12-05', targetType: 'SUNSET' };
    const next = { date: '2026-12-06', targetType: 'SUNSET' };
    const out = indexServedSolar([rise, set, next]);
    expect(Array.from(out.keys())).toEqual(['2026-12-05', '2026-12-06']);
    expect(out.get('2026-12-05')).toEqual({ SUNRISE: rise, SUNSET: set });
    expect(out.get('2026-12-05').SUNRISE).toBe(rise);
    expect(out.get('2026-12-06')).toEqual({ SUNSET: next });
  });

  it('leaves out a window flagged past, since the briefing did not serve it', () => {
    const past = { date: '2026-12-04', targetType: 'SUNRISE', past: true };
    expect(indexServedSolar([past]).size).toBe(0);
  });

  it('leaves out a window with no date, no targetType, or no object', () => {
    expect(indexServedSolar([null, {}, { date: '2026-12-05' }, { targetType: 'SUNSET' }]).size).toBe(0);
  });

  it('lets a later window of the same date and type replace an earlier one', () => {
    const first = { date: '2026-12-05', targetType: 'SUNSET', label: 'first' };
    const second = { date: '2026-12-05', targetType: 'SUNSET', label: 'second' };
    expect(indexServedSolar([first, second]).get('2026-12-05')).toEqual({ SUNSET: second });
  });
});

describe('indexHighWaterDays', () => {
  const ahead = '2026-12-05T12:00:00';

  it('keeps a day flagged exactly true whose window ends after now', () => {
    const day = { date: '2026-12-05', daylightHighWater: true, windowEnd: ahead };
    const out = indexHighWaterDays([day], NOW);
    expect(Array.from(out.keys())).toEqual(['2026-12-05']);
    expect(out.get('2026-12-05')).toBe(day);
  });

  it('drops a day whose flag is truthy but not exactly true', () => {
    expect(indexHighWaterDays([{ date: '2026-12-05', daylightHighWater: 'yes', windowEnd: ahead }], NOW).size).toBe(0);
    expect(indexHighWaterDays([{ date: '2026-12-05', daylightHighWater: false, windowEnd: ahead }], NOW).size).toBe(0);
  });

  it('drops a day whose window has ended, or has no parseable end', () => {
    const ended = { date: '2026-12-05', daylightHighWater: true, windowEnd: '2026-12-05T09:00:00' };
    const noEnd = { date: '2026-12-06', daylightHighWater: true, windowEnd: 'bad' };
    expect(indexHighWaterDays([ended, noEnd], NOW).size).toBe(0);
  });

  it('drops a day with no date and a null entry', () => {
    expect(indexHighWaterDays([null, { daylightHighWater: true, windowEnd: ahead }], NOW).size).toBe(0);
  });

  it('keeps the first day when two share a date', () => {
    const first = { date: '2026-12-05', daylightHighWater: true, windowEnd: ahead, hwTime: 'first' };
    const second = { date: '2026-12-05', daylightHighWater: true, windowEnd: ahead, hwTime: 'second' };
    expect(indexHighWaterDays([first, second], NOW).get('2026-12-05')).toBe(first);
  });

  it('reads anything that is not an array as no days', () => {
    expect(indexHighWaterDays(null, NOW).size).toBe(0);
    expect(indexHighWaterDays({ date: '2026-12-05' }, NOW).size).toBe(0);
  });
});

describe('makeLendFor', () => {
  const entry = { tide: { id: 1 }, eventTime: '2026-12-05T15:00:00' };
  const tides = new Map([['2026-12-05:SUNSET', entry]]);

  it('returns the entry for the window when its event time has not elapsed', () => {
    const lend = makeLendFor(tides, () => false);
    expect(lend('2026-12-05', 'SUNSET')).toBe(entry);
  });

  it('asks the elapsed test about the entry\'s own event time', () => {
    const asked = [];
    makeLendFor(tides, (t) => { asked.push(t); return false; })('2026-12-05', 'SUNSET');
    expect(asked).toEqual(['2026-12-05T15:00:00']);
  });

  it('returns null once the event time has elapsed', () => {
    expect(makeLendFor(tides, () => true)('2026-12-05', 'SUNSET')).toBeNull();
  });

  it('returns null for a window the map does not hold, without asking the elapsed test', () => {
    let asked = 0;
    const lend = makeLendFor(tides, () => { asked += 1; return false; });
    expect(lend('2026-12-05', 'SUNRISE')).toBeNull();
    expect(asked).toBe(0);
  });

  it('returns null for a stored null entry', () => {
    const lend = makeLendFor(new Map([['2026-12-05:SUNSET', null]]), () => false);
    expect(lend('2026-12-05', 'SUNSET')).toBeNull();
  });

  it('reads anything that is not a Map as empty', () => {
    expect(makeLendFor(null, () => false)('2026-12-05', 'SUNSET')).toBeNull();
    expect(makeLendFor({ '2026-12-05:SUNSET': entry }, () => false)('2026-12-05', 'SUNSET')).toBeNull();
  });
});

describe('servedSolarKeys', () => {
  it('lists "date:targetType" for each served window, in order', () => {
    const keys = servedSolarKeys([
      { date: '2026-12-05', targetType: 'SUNRISE' },
      { date: '2026-12-05', targetType: 'SUNSET' },
    ]);
    expect(Array.from(keys)).toEqual(['2026-12-05:SUNRISE', '2026-12-05:SUNSET']);
  });

  it('leaves out a window flagged past', () => {
    expect(servedSolarKeys([{ date: '2026-12-04', targetType: 'SUNRISE', past: true }]).size).toBe(0);
  });

  it('leaves out a window with no date, no targetType, or no object', () => {
    expect(servedSolarKeys([null, {}, { date: '2026-12-05' }, { targetType: 'SUNSET' }]).size).toBe(0);
  });
});

describe('pastWindowKeys', () => {
  it('lists the key of each past window carrying a date and a targetType', () => {
    const keys = pastWindowKeys([
      { date: '2026-12-04', targetType: 'SUNRISE' },
      { date: '2026-12-04', targetType: 'SUNSET', past: true },
    ]);
    expect(Array.from(keys)).toEqual(['2026-12-04:SUNRISE', '2026-12-04:SUNSET']);
  });

  it('leaves out a window with no date, no targetType, or no object', () => {
    expect(pastWindowKeys([null, {}, { date: '2026-12-04' }, { targetType: 'SUNSET' }]).size).toBe(0);
  });
});

describe('pastDayEntries', () => {
  const sunrise = { solarEventTime: '2026-12-04T07:40:00' };

  it('returns the (date, entry) pairs on or before today, in the map\'s order', () => {
    const days = new Map([
      ['2026-12-04', { sunrise }],
      ['2026-12-05', { sunset: sunrise }],
      ['2026-12-06', { sunrise }],
    ]);
    expect(pastDayEntries({ forecastsByDate: days }, '2026-12-05')).toEqual([
      ['2026-12-04', { sunrise }],
      ['2026-12-05', { sunset: sunrise }],
    ]);
  });

  it('skips an empty date', () => {
    const days = new Map([['', { sunrise }], [null, { sunrise }], ['2026-12-04', { sunrise }]]);
    expect(pastDayEntries({ forecastsByDate: days }, '2026-12-05')).toEqual([['2026-12-04', { sunrise }]]);
  });

  it('keeps every dated day when today is not given', () => {
    const days = new Map([['2026-12-04', null], ['2099-01-01', null]]);
    expect(pastDayEntries({ forecastsByDate: days }, undefined)).toEqual([['2026-12-04', null], ['2099-01-01', null]]);
  });

  it('returns nothing for a location with no Map of days', () => {
    expect(pastDayEntries(null, '2026-12-05')).toEqual([]);
    expect(pastDayEntries({}, '2026-12-05')).toEqual([]);
    expect(pastDayEntries({ forecastsByDate: { '2026-12-04': {} } }, '2026-12-05')).toEqual([]);
  });
});

describe('foldPastRow', () => {
  it('creates the window with the row\'s raw event time', () => {
    const byKey = new Map();
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', { solarEventTime: '2026-12-04T07:40:00' });
    expect(Array.from(byKey)).toEqual([
      ['2026-12-04:SUNRISE', { date: '2026-12-04', targetType: 'SUNRISE', earliestEventTime: '2026-12-04T07:40:00' }],
    ]);
  });

  it('creates the window with a null time when the row carries none', () => {
    const byKey = new Map();
    foldPastRow(byKey, '2026-12-04', 'SUNSET', {});
    expect(byKey.get('2026-12-04:SUNSET')).toEqual({
      date: '2026-12-04', targetType: 'SUNSET', earliestEventTime: null,
    });
  });

  it('creates the window with a null time when the row\'s time does not parse', () => {
    const byKey = new Map();
    foldPastRow(byKey, '2026-12-04', 'SUNSET', { solarEventTime: 'bad' });
    expect(byKey.get('2026-12-04:SUNSET').earliestEventTime).toBeNull();
  });

  it('keeps the earlier time when a later row arrives', () => {
    const byKey = new Map();
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', { solarEventTime: '2026-12-04T07:40:00' });
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', { solarEventTime: '2026-12-04T07:55:00' });
    expect(byKey.get('2026-12-04:SUNRISE').earliestEventTime).toBe('2026-12-04T07:40:00');
  });

  it('takes the earlier time when an earlier row arrives, as the raw string', () => {
    const byKey = new Map();
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', { solarEventTime: '2026-12-04T07:55:00' });
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', { solarEventTime: '2026-12-04T07:40:00' });
    expect(byKey.get('2026-12-04:SUNRISE').earliestEventTime).toBe('2026-12-04T07:40:00');
  });

  it('keeps the first spelling when a later row names the same instant spelled differently', () => {
    const byKey = new Map();
    foldPastRow(byKey, '2026-12-05', 'SUNRISE', { solarEventTime: '2026-12-05T07:40:00' });
    foldPastRow(byKey, '2026-12-05', 'SUNRISE', { solarEventTime: '2026-12-05T07:40:00Z' });
    expect(byKey.get('2026-12-05:SUNRISE').earliestEventTime).toBe('2026-12-05T07:40:00');
  });

  it('fills a window\'s missing time from a later row, and keeps the same window object', () => {
    const byKey = new Map();
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', {});
    const window = byKey.get('2026-12-04:SUNRISE');
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', { solarEventTime: '2026-12-04T07:40:00' });
    expect(byKey.get('2026-12-04:SUNRISE')).toBe(window);
    expect(window.earliestEventTime).toBe('2026-12-04T07:40:00');
  });

  it('does not let an unparseable row clear a time already held', () => {
    const byKey = new Map();
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', { solarEventTime: '2026-12-04T07:40:00' });
    foldPastRow(byKey, '2026-12-04', 'SUNRISE', { solarEventTime: 'bad' });
    expect(byKey.get('2026-12-04:SUNRISE').earliestEventTime).toBe('2026-12-04T07:40:00');
  });
});

describe('foldPastDay', () => {
  it('folds the sunrise row, then the sunset row', () => {
    const byKey = new Map();
    foldPastDay(byKey, '2026-12-04', {
      sunset: { solarEventTime: '2026-12-04T15:50:00' },
      sunrise: { solarEventTime: '2026-12-04T07:40:00' },
    });
    expect(Array.from(byKey.keys())).toEqual(['2026-12-04:SUNRISE', '2026-12-04:SUNSET']);
    expect(byKey.get('2026-12-04:SUNRISE').earliestEventTime).toBe('2026-12-04T07:40:00');
    expect(byKey.get('2026-12-04:SUNSET').earliestEventTime).toBe('2026-12-04T15:50:00');
  });

  it('folds only the slot that has a row', () => {
    const byKey = new Map();
    foldPastDay(byKey, '2026-12-04', { sunrise: null, sunset: {} });
    expect(Array.from(byKey.keys())).toEqual(['2026-12-04:SUNSET']);
  });

  it('folds nothing for a day with no entry', () => {
    const byKey = new Map();
    foldPastDay(byKey, '2026-12-04', undefined);
    foldPastDay(byKey, '2026-12-04', null);
    expect(byKey.size).toBe(0);
  });
});

describe('sortPastWindows', () => {
  it('orders by date, with sunrise before sunset on one date', () => {
    const byKey = new Map([
      ['b', { date: '2026-12-05', targetType: 'SUNRISE' }],
      ['c', { date: '2026-12-04', targetType: 'SUNSET' }],
      ['a', { date: '2026-12-04', targetType: 'SUNRISE' }],
      ['d', { date: '2026-12-05', targetType: 'SUNSET' }],
    ]);
    expect(sortPastWindows(byKey).map((w) => `${w.date} ${w.targetType}`)).toEqual([
      '2026-12-04 SUNRISE', '2026-12-04 SUNSET', '2026-12-05 SUNRISE', '2026-12-05 SUNSET',
    ]);
  });

  it('keeps the map\'s order for two windows of the same date and type', () => {
    const first = { date: '2026-12-04', targetType: 'SUNRISE', earliestEventTime: 'first' };
    const second = { date: '2026-12-04', targetType: 'SUNRISE', earliestEventTime: 'second' };
    const third = { date: '2026-12-04', targetType: 'SUNRISE', earliestEventTime: 'third' };
    const out = sortPastWindows(new Map([['x', first], ['y', second], ['z', third]]));
    expect(out.map((w) => w.earliestEventTime)).toEqual(['first', 'second', 'third']);
  });

  it('returns the window objects themselves', () => {
    const w = { date: '2026-12-04', targetType: 'SUNRISE' };
    expect(sortPastWindows(new Map([['k', w]]))[0]).toBe(w);
  });

  it('returns an empty array for no windows', () => {
    expect(sortPastWindows(new Map())).toEqual([]);
  });
});

describe('tideFlipInstants', () => {
  const eventAt = Date.parse('2026-12-05T15:00:00Z');

  it('adds the afterglow to each served tide\'s event time', () => {
    const tides = new Map([
      ['a', { eventTime: '2026-12-05T15:00:00' }],
      ['b', { eventTime: '2026-12-05T16:00:00Z' }],
    ]);
    expect(tideFlipInstants(tides, 1800000)).toEqual([eventAt + 1800000, eventAt + HOUR + 1800000]);
  });

  it('adds nothing for an entry with no parseable event time, or no entry', () => {
    const tides = new Map([['a', null], ['b', {}], ['c', { eventTime: 'bad' }]]);
    expect(tideFlipInstants(tides, 1800000)).toEqual([]);
  });

  it('adds nothing for anything that is not a Map', () => {
    expect(tideFlipInstants(null, 1800000)).toEqual([]);
    expect(tideFlipInstants({ a: { eventTime: '2026-12-05T15:00:00' } }, 1800000)).toEqual([]);
  });
});

describe('pastWindowFlipInstants', () => {
  it('adds the afterglow to each past window\'s earliest event time', () => {
    const out = pastWindowFlipInstants([
      { earliestEventTime: '2026-12-04T07:40:00' },
      { earliestEventTime: '2026-12-05T07:42:00' },
    ], 1800000);
    expect(out).toEqual([Date.parse('2026-12-04T07:40:00Z') + 1800000, Date.parse('2026-12-05T07:42:00Z') + 1800000]);
  });

  it('adds nothing for a window with no parseable time, or no window', () => {
    expect(pastWindowFlipInstants([null, {}, { earliestEventTime: null }, { earliestEventTime: 'bad' }], 1800000)).toEqual([]);
  });

  it('reads anything that is not an array as none', () => {
    expect(pastWindowFlipInstants(null, 1800000)).toEqual([]);
    expect(pastWindowFlipInstants({ earliestEventTime: '2026-12-04T07:40:00' }, 1800000)).toEqual([]);
  });
});

describe('bigSeasEndInstants', () => {
  it('lists each day\'s window end, unshifted', () => {
    expect(bigSeasEndInstants([
      { windowEnd: '2026-12-05T12:00:00' },
      { windowEnd: '2026-12-06T09:30:00Z' },
    ])).toEqual([Date.parse('2026-12-05T12:00:00Z'), Date.parse('2026-12-06T09:30:00Z')]);
  });

  it('adds nothing for a day with no parseable end, or no day', () => {
    expect(bigSeasEndInstants([null, {}, { windowEnd: 'bad' }])).toEqual([]);
  });

  it('reads anything that is not an array as none', () => {
    expect(bigSeasEndInstants(null)).toEqual([]);
    expect(bigSeasEndInstants({ windowEnd: '2026-12-05T12:00:00' })).toEqual([]);
  });
});

describe('earliestAfter', () => {
  it('returns the smallest candidate strictly after now', () => {
    expect(earliestAfter([5000, 3000, 4000], 1000)).toBe(3000);
  });

  it('ignores a candidate equal to or before now', () => {
    expect(earliestAfter([1000, 500, 2000], 1000)).toBe(2000);
  });

  it('ignores a non-finite candidate', () => {
    expect(earliestAfter([NaN, Infinity, -Infinity, 4000], 1000)).toBe(4000);
  });

  it('returns null when nothing qualifies', () => {
    expect(earliestAfter([], 1000)).toBeNull();
    expect(earliestAfter([1000, 999], 1000)).toBeNull();
  });

  it('returns null when now is not a number', () => {
    expect(earliestAfter([4000], NaN)).toBeNull();
  });
});

describe('byCodeUnit', () => {
  it('orders strings by UTF-16 code units', () => {
    expect(['b', 'B', 'a', '2026-12-05', '2026-12-04'].sort(byCodeUnit))
      .toEqual(['2026-12-04', '2026-12-05', 'B', 'a', 'b']);
  });

  it('answers -1, 1 and 0 for less, greater and equal', () => {
    expect(byCodeUnit('2026-12-04', '2026-12-05')).toBe(-1);
    expect(byCodeUnit('2026-12-05', '2026-12-04')).toBe(1);
    expect(byCodeUnit('2026-12-05', '2026-12-05')).toBe(0);
  });

  it('compares the string form, as the default sort does', () => {
    expect(byCodeUnit(10, 9)).toBe(-1);
    expect(byCodeUnit(9, 10)).toBe(1);
  });

  it('puts undefined last, as the default sort does', () => {
    expect(byCodeUnit(undefined, 'a')).toBe(1);
    expect(byCodeUnit('a', undefined)).toBe(-1);
    expect(byCodeUnit(undefined, undefined)).toBe(0);
  });
});
