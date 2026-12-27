/**
 * The Map's window times over the base light and the selected place (ux-findings-plan.md F1).
 *
 * <p>What breaks if these fail: the unselected header prints a different minute from the card; home's minute prints
 * while an away light loads; a filler row gains a time; selecting a place remakes rows nothing changed.
 */
import { describe, it, expect } from 'vitest';
import { withScopedSolarTimes, withSelectedPlaceTimes } from '../utils/mapScopedTime.js';
import { formatEventTimeUk } from '../utils/conversions.js';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';

const DATE = '2026-01-15';
const LIGHT = { days: [{ date: DATE, sunrise: '08:28', sunset: '16:14' }] };
const BASE = { light: LIGHT, pending: false };

const loc = (id, name, sunset) => ({
  id, name, forecastsByDate: new Map([[DATE, { sunset: { solarEventTime: `${DATE}T${sunset}:00` } }]]),
});
const ANGEL = loc(1, 'Angel', '16:09');
const WOOD = loc(2, 'Wood', '16:33');
const LOCATIONS = [ANGEL, WOOD];
const SPOTS = [{ id: 1, name: 'Angel' }];

const served = {
  id: 'a', kind: 'solar', date: DATE, eventType: 'SUNSET', time: '16:21',
};
const past = {
  id: 'p', kind: 'solar', date: DATE, eventType: 'SUNSET', time: '16:00', served: false, past: true,
};
const filler = {
  id: 'f', kind: 'solar', date: DATE, eventType: 'SUNSET', time: '', served: false,
};
const night = { id: 'n', kind: 'astro', date: DATE, eventType: 'ASTRO', time: '17:40' };

const scope = (events, base) => withScopedSolarTimes({
  events, spots: SPOTS, locations: LOCATIONS, formatTimeUk: formatEventTimeUk, base,
});

describe('with no place selected', () => {
  it('prints the base\'s time on a served and on a past row', () => {
    expect(scope([served, past], BASE).map((row) => row.time)).toEqual(['16:14', '16:14']);
  });

  it('keeps the card\'s value with no base, and takes the scope\'s earliest for a past row (no card)', () => {
    const rows = scope([served, past], { light: null, pending: false });
    expect(rows[0]).toBe(served);
    expect(rows[1].time).toBe('16:09');
  });

  it('is blank while the base light loads, whatever home would have said', () => {
    expect(scope([served, past], { light: LIGHT, pending: true }).map((row) => row.time)).toEqual(['', '']);
  });

  it('leaves a filler and a night row as the same objects, base or not', () => {
    const rows = scope([filler, night], BASE);
    expect(rows[0]).toBe(filler);
    expect(rows[1]).toBe(night);
  });
});

describe('with a place selected', () => {
  const select = (events, selected) => withSelectedPlaceTimes({
    events, selected, formatTimeUk: formatEventTimeUk,
  });
  const unselected = scope([served, filler, night], BASE);

  it('prints that place\'s own time, over the base\'s', () => {
    expect(select(unselected, WOOD)[0].time).toBe('16:33');
  });

  it('leaves a filler and a night row as they were', () => {
    const rows = select(unselected, WOOD);
    expect(rows[1]).toBe(filler);
    expect(rows[2]).toBe(night);
  });

  it('returns the same list when nothing is selected, and when the selection changes nothing', () => {
    expect(select(unselected, null)).toBe(unselected);
    const atBase = loc(3, 'At base', '16:14');
    expect(select(unselected, atBase)).toBe(unselected);
    const untimed = { id: 4, name: 'Nowhere', forecastsByDate: new Map() };
    expect(select(unselected, untimed)).toBe(unselected);
  });
});

describe('fillers, held space and the other sources of a place\'s time', () => {
  const DAY = '2026-10-13';
  const fmt = (utc) => (utc ? utc.slice(11, 16) : null);
  const filler = (over = {}) => ({
    id: 'f', kind: 'solar', date: DAY, eventType: 'SUNSET', label: 'Sunset', time: '17:00', served: false, ...over,
  });
  const run = (events, base) => withScopedSolarTimes({
    events, spots: [], locations: [], formatTimeUk: fmt, base,
  });
  const settled = { light: { days: [{ date: DAY, sunrise: '06:30', sunset: '17:20' }] }, pending: false };

  it('gives a filler with a lent time the base\'s, and leaves one without', () => {
    expect(run([filler()], settled)[0].time).toBe('17:20');
    const bare = filler({ time: '' });
    expect(run([bare], settled)[0]).toBe(bare);
    const lent = filler();
    expect(run([lent], { light: undefined, pending: false })[0]).toBe(lent);
  });

  it('blanks and marks while the light loads, but never a filler with no time', () => {
    const [lent, bare, served] = run(
      [filler(), filler({ time: '' }), filler({ time: '', served: true })], { light: undefined, pending: true },
    );
    expect(lent).toMatchObject({ time: '', timePending: true });
    expect(bare.timePending).toBeUndefined();
    expect(served).toMatchObject({ time: '', timePending: true });
    expect(run([served], settled)[0]).toStrictEqual(filler({ time: '17:20', served: true }));
  });

  const select = (row, extra) => withSelectedPlaceTimes({
    events: [row], selected: { id: 9, name: 'Own', forecastsByDate: new Map() }, formatTimeUk: fmt, ...extra,
  })[0];

  it('takes a selected place\'s time from its briefing slot, then from its score row', () => {
    const slotIndex = buildSlotIndex([{
      date: DAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        unregioned: [],
        regions: [{ slots: [{ locationId: 9, locationName: 'Own', solarEventTime: `${DAY}T17:03:00` }] }],
      }],
    }]);
    expect(select(filler({ served: true }), { slotIndex }).time).toBe('17:03');
    const scoreIndex = buildScoreIndex([{
      locationId: 9, locationName: 'Own', date: DAY, targetType: 'SUNSET', goldenHourEnd: `${DAY}T17:05:00`,
    }]);
    expect(select(filler({ served: true }), { scoreIndex }).time).toBe('17:05');
  });
});
