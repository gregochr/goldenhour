import { describe, it, expect } from 'vitest';
import { bigSeasFor, bigSeasCopy } from '../utils/bigSeas.js';
import { bigSeasChipItems, NO_BIG_SEAS_CHIPS } from '../utils/bigSeasChips.js';
import {
  SATURDAY, SUNDAY, THURSDAY_MORNING, solarRow, weekEvents,
} from './bigSeasFixtures.js';

/**
 * Whole shapes and identities of the big-seas helpers: which keys exist (absent is not the same as undefined),
 * and that every "nothing" answer is the one frozen object a memo compares against.
 */
const events = weekEvents();
const rowOf = (id) => events.find((r) => r.id === id);

describe('bigSeasFor: every "no line" answer is one frozen object', () => {
  const sunrise = rowOf('solar:2026-10-24:SUNRISE');
  const none = bigSeasFor(undefined, sunrise, events, THURSDAY_MORNING);

  it.each([
    ['an empty list', () => bigSeasFor([], sunrise, events, THURSDAY_MORNING)],
    ['no row', () => bigSeasFor([SATURDAY], null, events, THURSDAY_MORNING)],
    ['a past row', () => bigSeasFor([SATURDAY], solarRow('2026-10-24', 'SUNRISE', { past: true }), events,
      THURSDAY_MORNING)],
    ['no day left ahead', () => bigSeasFor([SATURDAY], rowOf('solar:2026-10-26:SUNRISE'), events,
      THURSDAY_MORNING)],
  ])('is the same object for %s', (_name, build) => {
    expect(build()).toBe(none);
    expect(Object.isFrozen(none)).toBe(true);
    expect(none).toStrictEqual({ form: null, day: null, aligned: false, jumpRow: null });
  });
});

describe('bigSeasCopy: key sets and order', () => {
  const copyOf = (id, days) => bigSeasCopy(bigSeasFor(days, rowOf(id), events, THURSDAY_MORNING));

  it('an ordinary full day has no lead key at all', () => {
    expect(Object.keys(copyOf('solar:2026-10-24:SUNRISE', [SATURDAY]))).toEqual(['line1', 'line2', 'action']);
  });

  it('a daylight high-water day puts lead last', () => {
    const day = {
      ...SATURDAY, alignedEvent: null, daylightHighWater: true,
    };
    expect(Object.keys(copyOf('solar:2026-10-24:SUNRISE', [day]))).toEqual(['line1', 'line2', 'action', 'lead']);
  });

  it('the compact form has line1, line2, action', () => {
    expect(Object.keys(copyOf('solar:2026-10-22:SUNSET', [SUNDAY]))).toEqual(['line1', 'line2', 'action']);
  });
});

describe('bigSeasChipItems: shape and the shared empty list', () => {
  const day = {
    ...SATURDAY,
    structures: [{
      locationId: 1, label: '', waveHeightM: '4.3', hwTime: '2026-10-24T15:58:00', aligned: true,
    }],
  };
  const roster = new Map([[1, { name: 'Roker', lat: 54.9, lon: -1.35, driveMinutes: null }]]);
  const sunset = { kind: 'solar', eventType: 'SUNSET', past: false };

  it('builds the whole item, in key order, falling back to the roster name, an empty region and a null drive', () => {
    const items = bigSeasChipItems(day, roster, 8, sunset);
    expect(items).toStrictEqual([{
      key: 'bs:1', locationId: 1, name: 'Roker', label: 'Roker', lat: 54.9, lng: -1.35, heightM: 4.3,
      ringed: true, day, structure: day.structures[0], regionName: '', driveMinutes: null,
    }]);
    expect(Object.keys(items[0])).toEqual(['key', 'locationId', 'name', 'label', 'lat', 'lng', 'heightM', 'ringed',
      'day', 'structure', 'regionName', 'driveMinutes']);
    expect(items[0].day).toBe(day);
  });

  it('rings every structure on the High-water row, aligned or not', () => {
    const unaligned = { ...day, structures: [{ ...day.structures[0], aligned: false }] };
    expect(bigSeasChipItems(unaligned, roster, 8, { kind: 'hw', past: false })[0].ringed).toBe(true);
  });

  it.each([
    ['no day', null, sunset, 8],
    ['no row', day, null, 8],
    ['a night row', day, { kind: 'astro', past: false }, 8],
    ['a past row', day, { ...sunset, past: true }, 8],
    ['street level', day, sunset, 13],
    ['a zoom that is not a number', day, sunset, Number.NaN],
  ])('returns the one frozen list for %s', (_name, d, row, zoom) => {
    expect(bigSeasChipItems(d, roster, zoom, row)).toBe(NO_BIG_SEAS_CHIPS);
  });
});
