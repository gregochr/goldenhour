/**
 * The Map's window times over the base light and the selected place (ux-findings-plan.md F1).
 *
 * <p>What breaks if these fail: the unselected header prints a different minute from the card; home's minute prints
 * while an away light loads; a filler row gains a time; selecting a place remakes rows nothing changed.
 */
import { describe, it, expect } from 'vitest';
import { withScopedSolarTimes, withSelectedPlaceTimes } from '../utils/mapScopedTime.js';
import { formatEventTimeUk } from '../utils/conversions.js';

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
