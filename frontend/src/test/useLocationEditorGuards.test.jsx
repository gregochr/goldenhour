/**
 * The race guards, request order and identities of editing a location (useLocationEditor), pinned before its parts
 * were split into their own hooks. Complements useLocationEditor.test.jsx.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../api/forecastApi.js', () => ({
  updateLocation: vi.fn(),
  fetchValleyFloorCandidates: vi.fn(),
  fetchValleyFloorCell: vi.fn(),
}));
vi.mock('../api/areaApi.js', () => ({ setLocationAliases: vi.fn() }));

import { updateLocation, fetchValleyFloorCandidates, fetchValleyFloorCell } from '../api/forecastApi.js';
import { setLocationAliases } from '../api/areaApi.js';
import useLocationEditor from '../hooks/useLocationEditor.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const LOC = {
  id: 1, name: 'Bamburgh', lat: 55.6, lon: -1.7, locationType: ['LANDSCAPE'],
  solarEventType: ['SUNRISE'], tideType: [], region: { id: 2 },
};
const OTHER = { ...LOC, id: 2, name: 'Craster' };
const SUB_REGIONS = [{ id: 30, kind: 'SUB_REGION', name: 'Coast', locationIds: [1] }];
const CAND = { metres: 120, lat: 55.5, lng: -1.8 };
const NO_ROUTE = { response: { status: 422, data: { code: 'NO_ROAD_ROUTE', error: 'No road route.' } } };

let props;

function setup(overrides = {}) {
  props = {
    areas: SUB_REGIONS,
    subRegions: SUB_REGIONS,
    aliasesByLocation: { 1: ['Castle'] },
    setAliasesByLocation: vi.fn(),
    refreshLocations: vi.fn().mockResolvedValue(undefined),
    refreshAreas: vi.fn().mockResolvedValue(undefined),
    onLocationsChanged: vi.fn(),
    ...overrides,
  };
  const hook = renderHook((p) => useLocationEditor(p), { initialProps: props });
  act(() => hook.result.current.start(LOC));
  return hook;
}

/** Starts a call without settling it. */
function start(fn) {
  let pending;
  act(() => { pending = fn(); });
  return pending;
}

/** Settles a held request and waits for the hook call that awaits it. */
async function settle(held, how, value, pending) {
  await act(async () => {
    held[how](value);
    await pending;
  });
}

/** Holds the next reply of an API function. */
function hold(mock) {
  const held = deferred();
  mock.mockReturnValueOnce(held.promise);
  return held;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('a floor lookup that no longer belongs to the editor', () => {
  it.each([
    ['resolve', { candidates: [CAND] }],
    ['reject', new Error('late')],
  ])('is dropped when another place was opened meanwhile (%s)', async (how, value) => {
    const held = hold(fetchValleyFloorCandidates);
    const { result } = setup();
    const pending = start(() => result.current.suggestFloor());

    act(() => result.current.start(OTHER));
    await settle(held, how, value, pending);

    expect(result.current.values).toMatchObject({
      name: 'Craster', floorCandidates: null, floorStatus: '', floorBusy: false,
    });
  });

  it('is dropped when a second lookup overtook it, which stays busy', async () => {
    const first = hold(fetchValleyFloorCandidates);
    const second = hold(fetchValleyFloorCandidates);
    const { result } = setup();
    const one = start(() => result.current.suggestFloor());
    start(() => result.current.suggestFloor());

    await settle(first, 'resolve', { candidates: [CAND] }, one);

    expect(result.current.values.floorCandidates).toBeNull();
    expect(result.current.values.floorBusy).toBe(true);
    await settle(second, 'resolve', { candidates: [] }, Promise.resolve());
    expect(result.current.values.floorBusy).toBe(false);
  });

  it.each([
    ['resolve', { gridLat: 9 }],
    ['reject', new Error('late')],
  ])('drops the cell of an earlier pick once another was made (%s)', async (how, value) => {
    const first = hold(fetchValleyFloorCell);
    hold(fetchValleyFloorCell);
    const { result } = setup();
    const one = start(() => result.current.pickFloor(CAND));
    start(() => result.current.pickFloor({ metres: 60, lat: 55.4, lng: -1.9 }));

    await settle(first, how, value, one);

    expect(result.current.values).toMatchObject({
      floorMetres: '60', floorCell: null, floorStatus: '', floorBusy: true,
    });
  });

  it('drops a candidate list that arrives after a candidate was picked', async () => {
    const list = hold(fetchValleyFloorCandidates);
    hold(fetchValleyFloorCell);
    const { result } = setup();
    const pending = start(() => result.current.suggestFloor());
    start(() => result.current.pickFloor(CAND));

    await settle(list, 'resolve', { candidates: [] }, pending);

    expect(result.current.values.floorBusy).toBe(true);
    expect(result.current.values.floorStatus).toBe('');
  });

  it('asks for the typed coordinates of the values on screen', async () => {
    hold(fetchValleyFloorCandidates);
    const { result } = setup();
    act(() => result.current.change('lat', '54.25'));
    act(() => result.current.change('lon', '-2.5'));

    start(() => result.current.suggestFloor());

    expect(fetchValleyFloorCandidates).toHaveBeenCalledWith(54.25, -2.5);
  });
});

describe('a save and what it may still touch', () => {
  it('makes its requests in order: location, areas, other names, locations, then tells the page', async () => {
    const order = [];
    updateLocation.mockImplementation(async () => { order.push('update'); });
    setLocationAliases.mockImplementation(async () => { order.push('names'); return ['X']; });
    const { result } = setup({
      refreshAreas: vi.fn(async () => { order.push('areas'); }),
      refreshLocations: vi.fn(async () => { order.push('locations'); }),
      onLocationsChanged: vi.fn(() => { order.push('told'); }),
    });
    act(() => result.current.change('aliases', 'X'));

    await act(async () => { await result.current.save(); });

    expect(order).toEqual(['update', 'areas', 'names', 'locations', 'told']);
  });

  it('puts the server\'s copy of the other names in the map, not the typed text', async () => {
    updateLocation.mockResolvedValue({});
    setLocationAliases.mockResolvedValue(['Server copy']);
    const { result } = setup();
    act(() => result.current.change('aliases', 'typed'));

    await act(async () => { await result.current.save(); });

    const [[updater]] = props.setAliasesByLocation.mock.calls;
    expect(updater({ 2: ['b'] })).toEqual({ 1: ['Server copy'], 2: ['b'] });
  });

  it.each([
    ['the areas are re-read', () => hold(props.refreshAreas), undefined],
    ['the other names are written', () => hold(setLocationAliases), ['X']],
    ['the locations are re-read', () => hold(props.refreshLocations), undefined],
  ])('writes nothing to the form when Cancel comes while %s', async (_name, arm, reply) => {
    const { result } = setup();
    act(() => result.current.change('aliases', 'X'));
    const held = arm();
    let ok;
    const pending = start(() => result.current.save().then((value) => { ok = value; }));
    await act(async () => { await Promise.resolve(); });

    act(() => result.current.cancel());
    act(() => result.current.start(OTHER));
    await settle(held, 'resolve', reply, pending);

    expect(ok).toBe(false);
    expect(result.current.editingId).toBe(2);
    expect(result.current.error).toBe('');
    expect(props.onLocationsChanged).toHaveBeenCalledTimes(1);
  });

  it('leaves a newer draft alone when the older save\'s other-names write fails late', async () => {
    const { result } = setup();
    act(() => result.current.change('aliases', 'X'));
    const names = hold(setLocationAliases);
    const pending = start(() => result.current.save());
    await act(async () => { await Promise.resolve(); });

    act(() => result.current.start(OTHER));
    await settle(names, 'reject', new Error('late'), pending);

    expect(result.current.errorField).toBeNull();
    expect(result.current.values.regionBaseline).toBe('2');
  });

  it('stays saving for the second save when the first finishes, and drops the first\'s failure', async () => {
    const first = hold(updateLocation);
    hold(updateLocation);
    const { result } = setup();
    const one = start(() => result.current.save());
    start(() => result.current.save());

    await settle(first, 'reject', NO_ROUTE, one);

    expect(result.current.saving).toBe(true);
    expect(result.current.error).toBe('');
    expect(result.current.values.drivePointRequired).toBe(false);
  });

  it('is no longer saving once another place is opened or the draft is discarded', () => {
    hold(updateLocation);
    const { result } = setup();
    start(() => result.current.save());
    act(() => result.current.start(OTHER));
    expect(result.current.saving).toBe(false);

    hold(updateLocation);
    start(() => result.current.save());
    act(() => result.current.discard());
    expect(result.current.saving).toBe(false);
  });

  it('still counts as current after discard, which touches no token, and after nothing else', async () => {
    const held = hold(updateLocation);
    const { result } = setup();
    const pending = start(() => result.current.save());

    act(() => result.current.discard());
    await settle(held, 'reject', new Error('late'), pending);

    expect(result.current.error).toBe('late');
    expect(result.current.values).toBeNull();
  });

  it('clears the last message and the names detail as the next save starts', async () => {
    updateLocation.mockResolvedValue({});
    setLocationAliases.mockRejectedValue({ response: { data: { error: 'Used' } } });
    const { result } = setup();
    act(() => result.current.change('aliases', 'X'));
    await act(async () => { await result.current.save(); });
    expect(result.current.aliasDetail).toBe('Used');
    hold(updateLocation);

    start(() => result.current.save());

    expect(result.current.error).toBe('');
    expect(result.current.errorField).toBeNull();
    expect(result.current.aliasDetail).toBe('');
  });

  it('reports a failed re-read after failed names as the save\'s own failure', async () => {
    updateLocation.mockResolvedValue({});
    setLocationAliases.mockRejectedValue(new Error('names'));
    const { result } = setup({ refreshLocations: vi.fn().mockRejectedValue(new Error('list down')) });
    act(() => result.current.change('aliases', 'X'));

    await act(async () => { await result.current.save(); });

    expect(result.current.error).toBe('list down');
    expect(result.current.errorField).toBeNull();
    expect(props.onLocationsChanged).not.toHaveBeenCalled();
  });
});

describe('the drive-point refusal on an edit', () => {
  async function refusedEdit() {
    updateLocation.mockRejectedValueOnce(NO_ROUTE);
    const hook = setup();
    await act(async () => { await hook.result.current.save(); });
    return hook;
  }

  it('asks for a drive point and puts the sentence on that field', async () => {
    const { result } = await refusedEdit();

    expect(result.current.error).toBe('No road route.');
    expect(result.current.errorField).toBe('drivePoint');
    expect(result.current.values.drivePointRequired).toBe(true);
  });

  it('is spent by picking a point, and not by clearing one', async () => {
    const { result } = await refusedEdit();

    act(() => result.current.setDrivePoint(null));
    expect(result.current.values.drivePointRequired).toBe(true);
    expect(result.current.errorField).toBe('drivePoint');

    act(() => result.current.setDrivePoint({ name: 'V', lat: 1, lon: 2 }));
    expect(result.current.values.drivePointRequired).toBe(false);
    expect(result.current.error).toBe('');
    expect(result.current.errorField).toBeNull();
  });

  it('picking a point leaves a message about another field alone', () => {
    const { result } = setup();
    act(() => result.current.change('name', ''));
    act(() => { void result.current.save(); });

    act(() => result.current.setDrivePoint({ name: 'V', lat: 1, lon: 2 }));

    expect(result.current.errorField).toBe('name');
    expect(result.current.error).not.toBe('');
  });

  it('setting a point with no draft open does nothing', () => {
    const { result } = setup();
    act(() => result.current.cancel());
    act(() => result.current.setDrivePoint({ name: 'V', lat: 1, lon: 2 }));
    expect(result.current.values).toBeNull();
  });
});

describe('late fill and identities', () => {
  it('fills both fields when the areas and the names land together', () => {
    const { result, rerender } = setup({ areas: null, subRegions: [], aliasesByLocation: null });
    rerender({ ...props, areas: SUB_REGIONS, subRegions: SUB_REGIONS, aliasesByLocation: { 1: ['Castle'] } });

    expect(result.current.values).toMatchObject({
      subRegionId: '30', subRegionsLoaded: true, aliases: 'Castle', aliasesLoaded: true,
    });
  });

  it('keeps each callback over a render that changes nothing it reads', () => {
    const { result, rerender } = setup();
    const names = ['start', 'cancel', 'discard', 'change', 'patch', 'setDrivePoint'];
    const before = names.map((name) => result.current[name]);

    rerender({ ...props, refreshLocations: vi.fn() });

    names.forEach((name, i) => expect(result.current[name]).toBe(before[i]));
  });

  it('remakes start and change when the sub-regions change, and keeps cancel', () => {
    const { result, rerender } = setup();
    const { start: was, change, cancel } = result.current;

    rerender({ ...props, subRegions: [...SUB_REGIONS] });

    expect(result.current.start).not.toBe(was);
    expect(result.current.change).not.toBe(change);
    expect(result.current.cancel).toBe(cancel);
  });
});
