/**
 * The rows Your places draws and the window each chip opens: the 3★ edge between a chip that opens its own window and
 * a quiet one, where an unrated row sorts against a 1★ one, and the order held while the area outlook is still out.
 */
import { describe, it, expect } from 'vitest';
import { placesRows, windowOfRow } from '../utils/placesRows.js';
import { buildScoreIndex } from '../utils/locationSheet.js';

const WINDOWS = [{ key: '2026-10-05:SUNSET', date: '2026-10-05', targetType: 'SUNSET', label: 'Mon sunset' }];
const WINDOW = { date: '2026-10-05', eventType: 'SUNSET' };
const AREA = { id: 9, name: 'Wall', kind: 'NAMED', locationIds: [1] };
const outlookAt = (topRating) => new Map([[9, [{ date: '2026-10-05', targetType: 'SUNSET', topRating }]]]);

/** The rows for places given as {@code [name, rating]} (no rating: not scored), bookmarked in that order. */
function rowsFor(places, { areas = [], outlook = null } = {}) {
  const spots = places.map(([name], i) => ({ id: i + 1, name }));
  const scoreIndex = buildScoreIndex(places.flatMap(([name, rating], i) => (rating ? [{
    locationId: i + 1, locationName: name, date: '2026-10-05', targetType: 'SUNSET', rating,
  }] : [])));
  return placesRows({
    bookmarkedAreas: areas,
    placeIds: new Set(spots.map((spot) => spot.id)),
    spots,
    windows: WINDOWS,
    scoreIndex,
    reachById: new Map(),
    allowedLocationIds: null,
    outlook,
  });
}

describe('windowOfRow at the quiet edge', () => {
  it.each([[2, null], [3, WINDOW], [4, WINDOW]])('a place rated %i★ opens %o', (rating, window) => {
    const [row] = rowsFor([['Craster', rating]]);

    expect(windowOfRow(row, WINDOWS, null)).toStrictEqual(window);
  });

  it.each([[2, null], [3, WINDOW], [4, WINDOW]])('an area topping out at %i★ opens %o', (rating, window) => {
    const outlook = outlookAt(rating);
    const [row] = rowsFor([], { areas: [AREA], outlook });

    expect(windowOfRow(row, WINDOWS, outlook)).toStrictEqual(window);
  });
});

describe('placesRows order', () => {
  it.each([
    ['the unrated one is held first', [['Alnmouth'], ['Bamburgh', 1]]],
    ['the rated one is held first', [['Bamburgh', 1], ['Alnmouth']]],
  ])('puts a 1★ place before an unrated one whose name sorts first: %s', (_, places) => {
    expect(rowsFor(places).map((row) => row.name)).toStrictEqual(['Bamburgh', 'Alnmouth']);
  });

  it('holds areas then places, with no figure and no door for the area, until the outlook lands', () => {
    const rows = rowsFor([['Craster', 5]], { areas: [AREA], outlook: null });

    expect(rows.map((row) => [row.name, row.rating])).toStrictEqual([['Wall', null], ['Craster', 5]]);
    expect(windowOfRow(rows[0], WINDOWS, null)).toBeNull();
  });
});

describe('placesRows with only areas bookmarked', () => {
  it('sorts them once the outlook is in, though no place score has been asked for', () => {
    const other = { id: 8, name: 'Alnmouth', kind: 'NAMED', locationIds: [2] };
    const outlook = new Map([
      [8, [{ date: '2026-10-05', targetType: 'SUNSET', topRating: 2 }]],
      [9, [{ date: '2026-10-05', targetType: 'SUNSET', topRating: 4 }]],
    ]);

    const rows = placesRows({
      bookmarkedAreas: [other, AREA], placeIds: new Set(), spots: [], windows: WINDOWS, scoreIndex: null,
      reachById: null, allowedLocationIds: null, outlook,
    });

    expect(rows.map((row) => row.name)).toStrictEqual(['Wall', 'Alnmouth']);
  });
});

describe('placesRows: a place the weather ruled out in every window it has answered', () => {
  const TWO = [
    { date: '2026-10-05', targetType: 'SUNSET' }, { date: '2026-10-06', targetType: 'SUNRISE' },
  ];
  const stood = (date, targetType, over = {}) => ({
    locationId: 1, locationName: 'Craster', date, targetType, rating: null, displayVerdict: 'STAND_DOWN',
    triageReason: 'HIGH_CLOUD', ...over,
  });
  const ruledOutOf = (rows, windows = TWO) => placesRows({
    bookmarkedAreas: [], placeIds: new Set([1]), spots: [{ id: 1, name: 'Craster' }], windows,
    scoreIndex: buildScoreIndex(rows), reachById: null, allowedLocationIds: null, outlook: null,
  })[0].ruledOut;
  const both = (second) => [stood('2026-10-05', 'SUNSET'), second];

  it('is ruled out when every window says so', () => {
    expect(ruledOutOf(both(stood('2026-10-06', 'SUNRISE')))).toBe(true);
  });

  it.each([
    ['one window has no row', null],
    ['one window is rated', stood('2026-10-06', 'SUNRISE', { rating: 2, displayVerdict: null, triageReason: null })],
    ['one window is a tide-only stand-down', stood('2026-10-06', 'SUNRISE', { triageReason: 'TIDE_MISALIGNED' })],
  ])('is not when %s', (_, second) => {
    expect(ruledOutOf(both(second).filter(Boolean))).toBe(false);
  });

  it('does not count an away day, and is not ruled out when every day is away', () => {
    const away = [TWO[0], { ...TWO[1], away: true }];
    expect(ruledOutOf([stood('2026-10-05', 'SUNSET')], away)).toBe(true);
    expect(ruledOutOf([], [{ ...TWO[0], away: true }])).toBe(false);
  });
});
