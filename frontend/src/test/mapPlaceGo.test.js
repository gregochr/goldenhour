/**
 * `utils/mapPlaceGo.js`: the place card's one go action (Fell F5g; getting-there-placement-plan.md §2): where it goes,
 * what it calls that place, and when the drive minutes may be shown. Coordinates only in the link. Places are invented.
 */
import { describe, it, expect } from 'vitest';
import { buildScoreIndex } from '../utils/locationSheet.js';
import {
  directionsUrl, driveFits, goDestination, placeGo,
} from '../utils/mapPlaceGo.js';

const TODAY = '2026-06-15';
const NEXT = '2026-06-16';
/** A place with no drive point, and the same place with one. */
const PIN = { id: 7, name: 'Example Farm shore', lat: 54.57, lon: -3.17 };
const POINT = {
  ...PIN, drivePointName: 'Example village car park', drivePointLat: 54.55, drivePointLon: -3.15,
};
const TO_PIN = 'https://www.google.com/maps/dir/?api=1&destination=54.57,-3.17';
const TO_POINT = 'https://www.google.com/maps/dir/?api=1&destination=54.55,-3.15';
const SUNSET = { kind: 'solar', eventType: 'SUNSET', date: TODAY };
const SUNRISE = { kind: 'solar', eventType: 'SUNRISE', date: NEXT };
const scores = buildScoreIndex([
  {
    locationId: 7, locationName: 'Example Farm shore', date: TODAY, targetType: 'SUNSET', rating: 4,
    goldenHourEnd: `${TODAY}T20:10:00Z`,
  },
  {
    locationId: 7, locationName: 'Example Farm shore', date: NEXT, targetType: 'SUNRISE', rating: 4,
    blueHourEnd: `${NEXT}T04:30:00Z`,
  },
]);
const go = (over = {}) => {
  const {
    driveMinutes, walkMinutes, ...rest
  } = { driveMinutes: 70, walkMinutes: null, ...over };
  return placeGo({
    location: PIN, event: SUNSET, scoreIndex: scores, journey: { driveMinutes, walkMinutes }, driveTo: null, ...rest,
  });
};
const atPoint = (over = {}) => go({ location: POINT, driveTo: POINT.drivePointName, ...over });

describe('placeGo, what is under the label', () => {
  it('leave time, with a drive point: arrival first, then the drive and where to', () => {
    expect(atPoint()).toMatchObject({
      label: 'Leave by 19:40',
      sub: 'Arrive 20:50, 1h 10min drive to Example village car park',
      href: TO_POINT,
    });
  });

  it('leave time, without a drive point: the destination is the place', () => {
    expect(go()).toMatchObject({
      label: 'Leave by 19:40', sub: 'Arrive 20:50, 1h 10min drive to Example Farm shore', href: TO_PIN,
    });
  });

  it('keeps the day word when the departure falls on the day before the event', () => {
    expect(go({ event: SUNRISE, driveMinutes: 360 })).toMatchObject({
      label: 'Leave by 23:10 (Mon)', sub: 'Arrive 05:10, 6h drive to Example Farm shore',
    });
  });

  it.each([
    ['an aurora window', { kind: 'aurora', eventType: 'AURORA', date: TODAY }],
    ['an astro window', { kind: 'astro', eventType: 'ASTRO', date: TODAY }],
    ['High water', { kind: 'hw', eventType: 'HIGH_WATER', date: TODAY }],
  ])('no leave time on %s: Directions over the drive and destination', (_name, event) => {
    expect(atPoint({ event })).toMatchObject({
      label: 'Directions', sub: '1h 10min drive to Example village car park', href: TO_POINT,
    });
  });

  it('no recoverable event instant: Directions, keeping the drive', () => {
    expect(go({ scoreIndex: null })).toMatchObject({ label: 'Directions', sub: '1h 10min drive to Example Farm shore' });
  });

  it.each([
    ['no measured drive, no drive point', PIN, { driveMinutes: null }, 'To Example Farm shore', TO_PIN],
    ['no measured drive, a drive point', POINT, { driveMinutes: null }, 'To Example village car park', TO_POINT],
    ['a Lite reader (no drive at all)', POINT, { driveMinutes: undefined }, 'To Example village car park', TO_POINT],
  ])('%s: Directions over the destination', (_name, location, over, sub, href) => {
    expect(go({ location, ...over })).toMatchObject({ label: 'Directions', sub, href });
  });

  it('minutes to the pin while a drive point exists: no minutes, the drive point\'s link and name', () => {
    expect(go({ location: POINT, driveTo: null, distanceMiles: 54 })).toMatchObject({
      label: 'Directions', sub: 'To Example village car park', href: TO_POINT,
    });
  });

  it.each([
    ['the place has no drive point', PIN],
    ['the drive point has moved to another name', POINT],
  ])('minutes to a drive point, but %s: no minutes', (_name, location) => {
    const result = go({ location, driveTo: 'Old lay-by' });
    expect(result.label).toBe('Directions');
    expect(result.sub).toBe(`To ${goDestination(location).name}`);
    expect(result.name).not.toMatch(/drive|arrive/);
  });

  it('has no leave-by or drive on a past window (the caller draws no go action there)', () => {
    expect(go({ event: { ...SUNSET, past: true } })).toMatchObject({ label: 'Directions', sub: 'To Example Farm shore' });
  });

  it('reads the day card (no event) as Directions', () => {
    expect(go({ event: null, driveMinutes: null }).label).toBe('Directions');
  });
});

describe('placeGo, the accessible name', () => {
  it('says the label, the drive and destination, the miles, the arrival and that it opens maps', () => {
    expect(go({ distanceMiles: 54 }).name).toBe(
      'Leave by 19:40, Arrive 20:50, 1h 10min drive to Example Farm shore, 54 mi, arriving 20 minutes before sunset. '
      + 'Opens maps in a new tab.',
    );
  });

  it('says no miles for minutes to a drive point', () => {
    expect(atPoint({ distanceMiles: 54 }).name).toBe(
      'Leave by 19:40, Arrive 20:50, 1h 10min drive to Example village car park, arriving 20 minutes before sunset. '
      + 'Opens maps in a new tab.',
    );
  });

  it('says sunrise for a sunrise', () => {
    expect(go({ event: SUNRISE, driveMinutes: 22 }).name).toContain('20 minutes before sunrise.');
  });

  it('says where to when there is no drive, and no miles', () => {
    expect(go({ driveMinutes: null, distanceMiles: 54 }).name)
      .toBe('Directions, To Example Farm shore. Opens maps in a new tab.');
  });
});

// Every state of the plan's section 2 table: the name holds the visible words, whole and in order.
describe('placeGo, the name starts with what the button shows', () => {
  it.each([
    ['minutes fit, a leave time', atPoint, {}],
    ['minutes fit, a leave time, miles to the pin', go, { distanceMiles: 54 }],
    ['minutes fit, a night', atPoint, { event: { kind: 'astro', eventType: 'ASTRO', date: TODAY } }],
    ['minutes fit, High water', atPoint, { event: { kind: 'hw', eventType: 'HIGH_WATER', date: TODAY } }],
    ['no minutes', go, { driveMinutes: null }],
    ['minutes that do not fit', go, { location: POINT, driveTo: null }],
  ])('%s', (_name, state, over) => {
    const { label, sub, name } = state(over);
    expect(name.startsWith(`${label}, ${sub}`)).toBe(true);
  });
});

describe('where "go" goes, and whether the minutes fit it', () => {
  it('is the drive point whenever the place has one, measured or not, with its name', () => {
    expect(goDestination(POINT)).toEqual({ lat: 54.55, lon: -3.15, name: 'Example village car park' });
    expect(goDestination(PIN)).toEqual({ lat: 54.57, lon: -3.17, name: 'Example Farm shore' });
  });

  it.each([
    ['no latitude', { drivePointLat: null }],
    ['no longitude', { drivePointLon: undefined }],
    ['no name', { drivePointName: null }],
  ])('is the place for a drive point with %s', (_name, over) => {
    expect(goDestination({ ...POINT, ...over })).toEqual({ lat: 54.57, lon: -3.17, name: 'Example Farm shore' });
  });

  it('fits when the minutes and the destination are the same point, or both the pin', () => {
    expect(driveFits(POINT, 'Example village car park')).toBe(true);
    expect(driveFits(PIN, null)).toBe(true);
    expect(driveFits(PIN, undefined)).toBe(true);
    expect(driveFits(POINT, null)).toBe(false);
    expect(driveFits(PIN, 'Example village car park')).toBe(false);
    expect(driveFits(POINT, 'Old lay-by')).toBe(false);
  });

  it('carries a destination of coordinates and nothing else', () => {
    const url = new URL(go({ driveMinutes: null }).href);
    expect([...url.searchParams.keys()].sort()).toEqual(['api', 'destination']);
    expect(url.searchParams.get('destination')).toMatch(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/);
    expect(directionsUrl(1.5, -2.25)).toBe('https://www.google.com/maps/dir/?api=1&destination=1.5,-2.25');
  });
});

describe('placeGo, the walk from the drive point (parking-spots-plan)', () => {
  it('leaves earlier for a long walk and says so, the arrival and walk first', () => {
    expect(atPoint({ walkMinutes: 45 })).toMatchObject({
      label: 'Leave by 19:05',
      sub: 'Arrive 20:15 for a 45 min walk, 1h 10min drive to Example village car park',
      name: 'Leave by 19:05, Arrive 20:15 for a 45 min walk, 1h 10min drive to Example village car park, '
        + 'arriving 55 minutes before sunset. Opens maps in a new tab.',
    });
  });

  it.each([
    [10, 'Arrive 20:50, 1h 10min drive to Example village car park'],
    [null, 'Arrive 20:50, 1h 10min drive to Example village car park'],
    [11, 'Arrive 20:49 for an 11 min walk, 1h 10min drive to Example village car park'],
    [18, 'Arrive 20:42 for an 18 min walk, 1h 10min drive to Example village car park'],
    [59, 'Arrive 20:01 for a 59 min walk, 1h 10min drive to Example village car park'],
    [60, 'Arrive 20:00 for a 1h walk, 1h 10min drive to Example village car park'],
    [85, 'Arrive 19:35 for a 1h 25min walk, 1h 10min drive to Example village car park'],
    [180, 'Arrive 18:00 for a 3h walk, 1h 10min drive to Example village car park'],
    [480, 'Arrive 13:00 for an 8h walk, 1h 10min drive to Example village car park'],
  ])('a walk of %s minutes', (walkMinutes, sub) => {
    expect(atPoint({ walkMinutes }).sub).toBe(sub);
  });

  it('drops the walk with the minutes when they were not measured to the destination', () => {
    expect(go({ location: POINT, driveTo: null, walkMinutes: 45 })).toMatchObject({
      label: 'Directions', sub: 'To Example village car park',
    });
  });
});
