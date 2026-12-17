/**
 * `utils/mapPlaceGo.js`: the place panel's one go action (Fell F5g), worded from `calloutFacts` and linked to a maps page
 * that carries coordinates and nothing else.
 */
import { describe, it, expect } from 'vitest';
import { buildScoreIndex } from '../utils/locationSheet.js';
import { directionsUrl, goDestination, placeGo } from '../utils/mapPlaceGo.js';

const TODAY = '2026-06-15';
const NEXT = '2026-06-16';
const PLACE = {
  id: 7, name: 'Cat Bells', lat: 54.57, lon: -3.17, drivePointLat: 54.55, drivePointLon: -3.15,
};
const SUNSET = { kind: 'solar', eventType: 'SUNSET', date: TODAY };
const SUNRISE = { kind: 'solar', eventType: 'SUNRISE', date: NEXT };
const scores = buildScoreIndex([
  {
    locationId: 7, locationName: 'Cat Bells', date: TODAY, targetType: 'SUNSET', rating: 4,
    goldenHourEnd: `${TODAY}T20:10:00Z`,
  },
  {
    locationId: 7, locationName: 'Cat Bells', date: NEXT, targetType: 'SUNRISE', rating: 4,
    blueHourEnd: `${NEXT}T04:30:00Z`,
  },
]);
const go = (over = {}) => placeGo({
  location: PLACE, event: SUNSET, scoreIndex: scores, driveMinutes: 108, driveTo: null, ...over,
});

describe('placeGo', () => {
  it('says "Leave by" over the drive and the arrival for a live solar window with a measured drive', () => {
    const result = go();
    expect(result.label).toBe('Leave by 19:02');
    expect(result.sub).toBe('1h 48min drive, arrive 20:50, 20 min before sunset');
  });

  it('marks a departure that falls on the day before the event, as the facts row does', () => {
    const result = go({ event: SUNRISE, driveMinutes: 360 });
    expect(result.label).toBe('Leave by 23:10 (Mon)');
    expect(result.sub).toBe('6h drive, arrive 05:10, 20 min before sunrise');
  });

  it('names the drive point the minutes are measured to', () => {
    expect(go({ driveTo: 'Portinscale' }).sub)
      .toBe('1h 48min drive to Portinscale, arrive 20:50, 20 min before sunset');
  });

  it('keeps the served miles after the drive, and drops them when the minutes are to a drive point', () => {
    expect(go({ distanceMiles: 54 }).sub).toBe('1h 48min drive · 54 mi, arrive 20:50, 20 min before sunset');
    expect(go({ distanceMiles: 54, driveTo: 'Portinscale' }).sub)
      .toBe('1h 48min drive to Portinscale, arrive 20:50, 20 min before sunset');
  });

  it.each([
    ['no measured drive', { driveMinutes: null }],
    ['a Lite reader (no drive at all)', { driveMinutes: undefined }],
  ])('reads "Directions" with no sub-line for %s', (_name, over) => {
    const result = go(over);
    expect(result.label).toBe('Directions');
    expect(result.sub).toBeNull();
  });

  it.each([
    ['an aurora window', { kind: 'aurora', eventType: 'AURORA', date: TODAY }],
    ['an astro window', { kind: 'astro', eventType: 'ASTRO', date: TODAY }],
  ])('reads "Directions" on %s, with the drive under it', (_name, event) => {
    const result = go({ event });
    expect(result.label).toBe('Directions');
    expect(result.sub).toBe('1h 48min drive');
  });

  it('reads "Directions" when the window has no recoverable event instant, keeping the drive', () => {
    const result = go({ scoreIndex: null });
    expect(result.label).toBe('Directions');
    expect(result.sub).toBe('1h 48min drive');
  });

  it('has no leave-by or drive on a past window (the caller draws no go action there)', () => {
    const result = go({ event: { ...SUNSET, past: true } });
    expect(result.label).toBe('Directions');
    expect(result.sub).toBeNull();
  });

  it('reads the day card (no event) as Directions', () => {
    expect(go({ event: null, driveMinutes: null }).label).toBe('Directions');
  });
});

describe('the directions link', () => {
  it('carries a destination of coordinates and nothing else', () => {
    const { href } = go({ driveMinutes: null });
    expect(href).toBe('https://www.google.com/maps/dir/?api=1&destination=54.57,-3.17');
    const url = new URL(href);
    expect([...url.searchParams.keys()].sort()).toEqual(['api', 'destination']);
    // Never an origin, a postcode or any word of an address.
    expect(href).not.toMatch(/origin|saddr|postcode/i);
    expect(url.searchParams.get('destination')).toMatch(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/);
  });

  it('goes to the drive point when the minutes are measured to one, else to the place', () => {
    expect(go({ driveTo: 'Portinscale' }).href).toContain('destination=54.55,-3.15');
    expect(go({ driveTo: null }).href).toContain('destination=54.57,-3.17');
  });

  it('goes to the place when the drive is not measured, even if the place has a drive point', () => {
    expect(go({ driveMinutes: null, driveTo: 'Portinscale' }).href).toContain('destination=54.57,-3.17');
  });

  it('goes to the place when the drive point has no coordinates', () => {
    const bare = { ...PLACE, drivePointLat: null, drivePointLon: undefined };
    expect(goDestination(bare, 90, 'Portinscale')).toEqual({ lat: 54.57, lon: -3.17 });
  });

  it('builds the URL from two numbers', () => {
    expect(directionsUrl(1.5, -2.25)).toBe('https://www.google.com/maps/dir/?api=1&destination=1.5,-2.25');
  });
});
