import { describe, it, expect } from 'vitest';
import {
  buildHeatSpots, buildHeatWindowStates, forecastScoreRows, stoodPointsFor,
} from '../utils/heatSpots.js';
import { weatherStoodOf, windowHasEvidence } from '../utils/mapStandDown.js';
import { isRuledOut } from '../utils/standDown.js';

/**
 * The Map's stand-down ground (big-seas-plan.md F3): the reason a stood place keeps, the list a
 * window hands the hatch and the 1-star field points. Pure filters over served rows; nothing here rates anything.
 */

const DATE = '2026-10-24';
const EVENTS = [{ date: DATE, targetType: 'SUNSET' }];

const loc = (id, name, regionName, lat = 55 + id / 10) => ({
  id, name, lat, lon: -1.5, regionName, locationType: ['LANDSCAPE'],
});

const rowOf = (id, name, fields) => ({
  locationId: id, locationName: name, date: DATE, targetType: 'SUNSET', rating: null, ...fields,
});

describe('buildHeatSpots — a stood place keeps its reason', () => {
  const locations = [loc(1, 'A', 'North'), loc(2, 'B', 'North'), loc(3, 'C', 'North'),
    loc(4, 'D', 'North'), loc(5, 'E', 'North'), loc(6, 'F', 'North')];

  it.each([
    ['a string', 'HIGH_CLOUD', 'HIGH_CLOUD'],
    ['a padded string', '  PRECIPITATION  ', 'PRECIPITATION'],
    ['an object\'s name', { name: 'LOW_VISIBILITY' }, 'LOW_VISIBILITY'],
    ['an object\'s reason field', { reason: 'HIGH_CLOUD' }, 'HIGH_CLOUD'],
    ['an object with neither', { other: 1 }, 'GENERIC'],
  ])('normalises %s the way hasTriageReason reads it', (_label, served, expected) => {
    const [spot] = buildHeatSpots(locations.slice(0, 1), [rowOf(1, 'A', { triageReason: served })], EVENTS);
    expect(spot.states).toEqual(['stood']);
    expect(spot.reasons).toEqual([expected]);
  });

  it('carries no reason for a rated, unrated or blank-reason place', () => {
    const spots = buildHeatSpots(locations.slice(0, 3), [
      rowOf(1, 'A', { rating: 4 }),
      rowOf(3, 'C', { triageReason: '   ' }),
    ], EVENTS);
    expect(spots.map((s) => s.reasons)).toEqual([[null], [null], [null]]);
  });

  it('a rating beats a triage reason: the place is rated and reasonless', () => {
    const [spot] = buildHeatSpots(locations.slice(0, 1), [rowOf(1, 'A', { rating: 3, triageReason: 'HIGH_CLOUD' })], EVENTS);
    expect(spot.states).toEqual(['rated']);
    expect(spot.reasons).toEqual([null]);
  });
});

describe('buildHeatWindowStates — the stood list', () => {
  const locations = [loc(1, 'A', 'North'), loc(2, 'B', 'South'), loc(3, 'C', 'South')];
  const rows = [
    rowOf(1, 'A', { triageReason: 'HIGH_CLOUD' }),
    rowOf(2, 'B', { triageReason: 'TIDE_MISALIGNED' }),
    rowOf(3, 'C', { rating: 4 }),
  ];
  const entry = buildHeatWindowStates(buildHeatSpots(locations, rows, EVENTS), EVENTS).get(`${DATE}:SUNSET`);

  it('lists every stood place with its reason, region NAME and join key — tide included', () => {
    expect(entry.stood).toEqual([
      {
        id: 1, name: 'A', lat: 55.1, lng: -1.5, reason: 'HIGH_CLOUD', rid: 'North', key: '#1',
      },
      {
        id: 2, name: 'B', lat: 55.2, lng: -1.5, reason: 'TIDE_MISALIGNED', rid: 'South', key: '#2',
      },
    ]);
  });

  it('stoodPointsFor tolerates a missing spot list', () => {
    expect(stoodPointsFor(null, 0)).toEqual([]);
  });

  it('a PAST window gets its stood list from the forecast rows', () => {
    const past = [{
      id: 1,
      name: 'A',
      forecastsByDate: new Map([[DATE, { sunset: { rating: null, triageReason: 'PRECIPITATION' } }]]),
    }];
    const pastRows = forecastScoreRows(past, EVENTS);
    const pastEntry = buildHeatWindowStates(buildHeatSpots(locations, pastRows, EVENTS), EVENTS)
      .get(`${DATE}:SUNSET`);
    expect(pastEntry.stood.map((p) => [p.key, p.reason])).toEqual([['#1', 'PRECIPITATION']]);
  });
});

describe('weatherStoodOf / windowHasEvidence', () => {
  it('drops TIDE_MISALIGNED only', () => {
    const list = [{ reason: 'HIGH_CLOUD' }, { reason: 'TIDE_MISALIGNED' }, { reason: null }];
    expect(weatherStoodOf(list)).toEqual([{ reason: 'HIGH_CLOUD' }, { reason: null }]);
    expect(weatherStoodOf(undefined)).toEqual([]);
  });

  it('counts a rated or a stood place as evidence, an unrated or na one as none', () => {
    expect(windowHasEvidence(new Map([['#1', 'stood']]))).toBe(true);
    expect(windowHasEvidence(new Map([['#1', 'rated']]))).toBe(true);
    expect(windowHasEvidence(new Map([['#1', 'unrated'], ['#2', 'na']]))).toBe(false);
    expect(windowHasEvidence(null)).toBe(false);
  });
});

describe('stoodPointsFor — the place name rides on the point', () => {
  it('carries the name and id of each stood place', () => {
    const spots = buildHeatSpots(
      [loc(1, 'A', 'North')],
      [rowOf(1, 'A', { triageReason: 'LOW_VISIBILITY' })],
      EVENTS,
    );
    const [point] = stoodPointsFor(spots, 0);
    expect(point).toMatchObject({ id: 1, name: 'A', reason: 'LOW_VISIBILITY', key: '#1' });
  });
});

describe('isRuledOut: only a weather stand-down on a score row reads Poor', () => {
  const row = (over) => ({ displayVerdict: 'STAND_DOWN', rating: null, triageReason: 'HIGH_CLOUD', ...over });

  it.each([['HIGH_CLOUD'], ['PRECIPITATION'], ['LOW_VISIBILITY'], ['GENERIC']])('is true for %s', (triageReason) => {
    expect(isRuledOut(row({ triageReason }))).toBe(true);
  });

  it.each([
    ['a tide-only stand-down', { triageReason: 'TIDE_MISALIGNED' }],
    ['a row with no reason', { triageReason: null }],
    ['a rated row', { rating: 2 }],
    ['an unrated row that was not stood down', { displayVerdict: 'UNRATED' }],
  ])('is false for %s', (_name, over) => {
    expect(isRuledOut(row(over))).toBe(false);
  });

  it('is false with no row at all', () => {
    expect(isRuledOut(null)).toBe(false);
    expect(isRuledOut(undefined)).toBe(false);
  });
});
