/**
 * The race guards and message rules of adding a location (useLocationAdd), pinned before its parts were split
 * into their own hooks. Complements useLocationAdd.test.jsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../api/forecastApi.js', () => ({
  addLocation: vi.fn(),
  geocodePlace: vi.fn(),
  enrichLocation: vi.fn(),
}));

import { addLocation, geocodePlace, enrichLocation } from '../api/forecastApi.js';
import useLocationAdd from '../hooks/useLocationAdd.js';
import { setAddOut } from '../utils/addInFlight.js';
import { deferred, start } from './locationHookKit.js';

const POINT = { name: 'Glenridding', lat: 54.5442, lon: -2.9505 };
const NO_ROUTE = { response: { status: 422, data: { code: 'NO_ROAD_ROUTE', error: 'No road route.' } } };

let refreshLocations;
let refreshAreas;

const setup = () => renderHook(() => useLocationAdd({ refreshLocations, refreshAreas }));

/** A form on manual coordinates, ready to submit. */
function manualSetup() {
  const hook = setup();
  act(() => hook.result.current.enterManually());
  act(() => {
    hook.result.current.set('manualName', 'Spot');
    hook.result.current.set('manualLat', '55.1');
    hook.result.current.set('manualLon', '-1.5');
  });
  return hook;
}

/** A named place, ready to look up. */
function namedSetup(name = 'Bamburgh') {
  const hook = setup();
  act(() => hook.result.current.set('placeName', name));
  return hook;
}

/** Settles a held request and waits for the hook call that awaits it. */
async function settle(held, how, value, pending) {
  await act(async () => {
    held[how](value);
    await pending;
    await held.promise.catch(() => {});
  });
}

async function refused(result, failure = NO_ROUTE) {
  addLocation.mockRejectedValueOnce(failure);
  await act(async () => { await result.current.submit(); });
}

beforeEach(() => {
  vi.resetAllMocks();
  // Some tests leave an add out for ever; the next one starts with none out.
  setAddOut(false);
  refreshLocations = vi.fn().mockResolvedValue(undefined);
  refreshAreas = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('a lookup overtaken by a second lookup', () => {
  it('keeps the newer lookup busy when the older reply lands, and ignores it', async () => {
    const first = deferred();
    const second = deferred();
    geocodePlace.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = namedSetup();
    const one = start(() => result.current.geocode());
    act(() => { result.current.set('placeName', 'Another place'); });
    const two = start(() => result.current.geocode());

    await settle(first, 'resolve', { lat: 1, lon: 1 }, one);

    expect(result.current.form.geocodeResult).toBeNull();
    expect(result.current.geocoding).toBe(true);
    expect(enrichLocation).not.toHaveBeenCalled();
    enrichLocation.mockReturnValue(deferred().promise);
    await settle(second, 'resolve', { lat: 2, lon: 2 }, two);
    expect(result.current.form.geocodeResult).toEqual({ lat: 2, lon: 2 });
    expect(result.current.geocoding).toBe(false);
  });

  it('ignores the older failure', async () => {
    const first = deferred();
    geocodePlace.mockReturnValueOnce(first.promise).mockReturnValueOnce(deferred().promise);
    const { result } = namedSetup();
    const one = start(() => result.current.geocode());
    act(() => { result.current.set('placeName', 'Another place'); });
    start(() => result.current.geocode());

    await settle(first, 'reject', new Error('old'), one);

    expect(result.current.form.geocodeError).toBe('');
    expect(result.current.geocoding).toBe(true);
  });

  it('stops saying it is enriching, and forgets the last place, as soon as the next lookup starts', async () => {
    geocodePlace.mockResolvedValueOnce({ lat: 1, lon: 1 }).mockReturnValueOnce(deferred().promise);
    enrichLocation.mockReturnValue(deferred().promise);
    const { result } = namedSetup();
    await act(async () => { await result.current.geocode(); });
    act(() => {
      result.current.set('enrichmentData', { bortleClass: 2 });
      result.current.set('geocodeError', 'stale');
      result.current.setDrivePoint(POINT);
    });
    expect(result.current.enriching).toBe(true);

    start(() => result.current.geocode());

    expect(result.current.enriching).toBe(false);
    expect(result.current.form).toMatchObject({
      geocodeError: '', geocodeResult: null, enrichmentData: null, drivePoint: null, drivePointRequired: false,
    });
  });
});

describe('the drive-point refusal', () => {
  it('asks for a drive point and puts the sentence on that field', async () => {
    const { result } = manualSetup();
    await refused(result);

    expect(result.current.error).toBe('No road route.');
    expect(result.current.errorField).toBe('drivePoint');
    expect(result.current.form.drivePointRequired).toBe(true);
  });

  it.each([
    ['another 422 code', { response: { status: 422, data: { code: 'OTHER', error: 'x' } } }],
    ['that code on another status', { response: { status: 400, data: { code: 'NO_ROAD_ROUTE', error: 'x' } } }],
    ['a 422 with no body', { response: { status: 422 }, message: 'x' }],
  ])('leaves the field unmarked for %s', async (_name, failure) => {
    const { result } = manualSetup();
    await refused(result, failure);

    expect(result.current.errorField).toBeNull();
    expect(result.current.form.drivePointRequired).toBe(false);
  });

  it('is spent by picking a point, and not by clearing one', async () => {
    const { result } = manualSetup();
    await refused(result);

    act(() => result.current.setDrivePoint(null));
    expect(result.current.form.drivePointRequired).toBe(true);
    expect(result.current.error).toBe('No road route.');

    act(() => result.current.setDrivePoint(POINT));
    expect(result.current.form.drivePoint).toEqual(POINT);
    expect(result.current.form.drivePointRequired).toBe(false);
    expect(result.current.error).toBe('');
    expect(result.current.errorField).toBeNull();
  });

  it.each(['manualLat', 'manualLon'])('goes when %s is typed, and the point and its walk stay', async (field) => {
    const { result } = manualSetup();
    act(() => result.current.setDrivePoint(POINT));
    act(() => result.current.setWalk('12'));
    await refused(result);

    act(() => result.current.set(field, '50'));

    expect(result.current.form.drivePoint).toEqual(POINT);
    expect(result.current.form.drivePointWalk).toBe('12');
    expect(result.current.form.drivePointRequired).toBe(false);
    expect(result.current.error).toBe('');
    expect(result.current.errorField).toBeNull();
  });

  it('keeps the point and the message when something other than the pin is typed', async () => {
    const { result } = manualSetup();
    act(() => result.current.setDrivePoint(POINT));
    await refused(result);

    act(() => result.current.set('manualName', 'Other'));

    expect(result.current.form.drivePoint).toEqual(POINT);
    expect(result.current.error).toBe('No road route.');
  });

  it.each(['enterManually', 'backToLookup'])('drops the point held on %s', (switchPin) => {
    const { result } = setup();
    act(() => result.current.setDrivePoint(POINT));

    act(() => result.current[switchPin]());

    expect(result.current.form.drivePoint).toBeNull();
  });

  it('leaves a message about another field alone', async () => {
    const { result } = manualSetup();
    act(() => result.current.set('manualName', ''));
    await act(async () => { await result.current.submit(); });

    act(() => result.current.setDrivePoint(POINT));
    act(() => result.current.set('manualLat', '50'));

    expect(result.current.error).toBe('Name is required.');
    expect(result.current.errorField).toBe('name');
  });

  it('goes when the lookup is started again, or manual entry is entered', async () => {
    geocodePlace.mockReturnValue(deferred().promise);
    const { result } = namedSetup();
    enrichLocation.mockReturnValue(deferred().promise);
    act(() => result.current.enterManually());
    act(() => {
      result.current.set('manualName', 'Spot');
      result.current.set('manualLat', '55.1');
      result.current.set('manualLon', '-1.5');
    });
    await refused(result);
    start(() => result.current.geocode());
    expect(result.current.errorField).toBeNull();
    expect(result.current.error).toBe('');

    await refused(result);
    expect(result.current.errorField).toBe('drivePoint');
    act(() => result.current.enterManually());
    expect(result.current.errorField).toBeNull();
    expect(result.current.error).toBe('');
  });
});

describe('saving', () => {
  it('clears the last message as the next save starts', async () => {
    const { result } = manualSetup();
    await refused(result);
    addLocation.mockReturnValueOnce(deferred().promise);

    start(() => result.current.submit());

    expect(result.current.error).toBe('');
    expect(result.current.errorField).toBeNull();
    expect(result.current.saving).toBe(true);
  });

  it('is left alone by a reset, which clears the rest of the form', async () => {
    addLocation.mockReturnValueOnce(deferred().promise);
    const { result } = manualSetup();
    start(() => result.current.submit());

    act(() => result.current.reset());

    expect(result.current.saving).toBe(true);
    expect(result.current.form.manualName).toBe('');
  });

  it('stays saving until the locations and the areas have been re-read, in that order', async () => {
    const order = [];
    const areas = deferred();
    addLocation.mockImplementation(async () => { order.push('add'); return { id: 3 }; });
    refreshLocations.mockImplementation(async () => { order.push('locations'); });
    refreshAreas.mockImplementation(() => { order.push('areas'); return areas.promise; });
    const { result } = manualSetup();
    const pending = start(() => result.current.submit());
    await act(async () => { await Promise.resolve(); });

    expect(order).toEqual(['add', 'locations', 'areas']);
    expect(result.current.saving).toBe(true);
    await settle(areas, 'resolve', undefined, pending);
    expect(result.current.saving).toBe(false);
    await expect(pending).resolves.toEqual({ id: 3 });
  });

  it('stays saving while a timed-out add re-reads the locations', async () => {
    const reread = deferred();
    refreshLocations.mockReturnValue(reread.promise);
    addLocation.mockRejectedValueOnce({ code: 'ECONNABORTED' });
    const { result } = manualSetup();
    const pending = start(() => result.current.submit());
    await act(async () => { await Promise.resolve(); });

    expect(result.current.saving).toBe(true);
    await settle(reread, 'resolve', undefined, pending);
    expect(result.current.saving).toBe(false);
  });
});
