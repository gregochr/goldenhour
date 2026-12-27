/**
 * The hooks' own lock (useLocationEditor, useLocationAdd): one press, one request, and nothing that a setter is
 * asked for while a save is out reaches the form.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../api/forecastApi.js', () => ({
  updateLocation: vi.fn(),
  fetchValleyFloorCandidates: vi.fn(),
  fetchValleyFloorCell: vi.fn(),
  addLocation: vi.fn(),
  geocodePlace: vi.fn(),
  enrichLocation: vi.fn(),
}));
vi.mock('../api/areaApi.js', () => ({ setLocationAliases: vi.fn() }));

import { updateLocation, fetchValleyFloorCandidates, addLocation } from '../api/forecastApi.js';
import { setLocationAliases } from '../api/areaApi.js';
import useLocationEditor from '../hooks/useLocationEditor.js';
import useLocationAdd from '../hooks/useLocationAdd.js';
import { buildEditValues, withSavedBaselines } from '../utils/locationEdit.js';
import { LOC, SUB_REGIONS, deferred, editorProps, start } from './locationHookKit.js';

let held;

beforeEach(() => {
  vi.resetAllMocks();
  held = deferred();
  updateLocation.mockReturnValue(held.promise);
  addLocation.mockReturnValue(held.promise);
});

const editor = (overrides) => renderHook((p) => useLocationEditor(p), { initialProps: editorProps(overrides) });

async function settle(pending, how = 'resolve', value = {}) {
  await act(async () => {
    held[how](value);
    await pending;
  });
}

describe('useLocationEditor while a save is out', () => {
  it('sends one request for two presses in one tick', async () => {
    const { result } = editor();
    act(() => result.current.start(LOC));
    let both;
    act(() => { both = [result.current.save(), result.current.save()]; });
    expect(updateLocation).toHaveBeenCalledTimes(1);
    await settle(Promise.all(both));
  });

  it('ignores every change asked for in the same tick as the press', async () => {
    const { result } = editor();
    act(() => result.current.start(LOC));
    let pending;
    act(() => {
      const { current } = result;
      pending = current.save();
      current.change('name', 'Typed');
      current.patch({ mistProne: true });
      current.setDrivePoint({ name: 'Village', lat: 55, lon: -1 });
      current.clearTidePoint();
      current.changeFloorHeight('12');
      current.clearFloor();
      void current.suggestFloor();
      void current.pickFloor({ metres: 3, lat: 1, lng: 2 });
    });
    expect(result.current.values).toMatchObject({
      name: 'Bamburgh', mistProne: false, drivePoint: null, floorMetres: '', floorCleared: false,
    });
    expect(fetchValleyFloorCandidates).not.toHaveBeenCalled();
    await settle(pending);
  });

  it('holds the same place\'s form, showing what was sent, while its save is still out', async () => {
    const { result } = editor();
    act(() => result.current.start(LOC));
    act(() => result.current.change('name', 'First'));
    const pending = start(result.current.save);
    act(() => result.current.cancel());
    act(() => result.current.start(LOC));
    act(() => result.current.change('name', 'Second'));
    expect(result.current.values.name).toBe('First');
    expect(result.current.saving).toBe(true);
    await settle(pending);
  });

  it('keeps a sub-region that landed during the save as its own baseline', async () => {
    setLocationAliases.mockRejectedValue(new Error('no'));
    const props = editorProps({ areas: null, subRegions: [] });
    const { result, rerender } = renderHook((p) => useLocationEditor(p), { initialProps: props });
    act(() => result.current.start(LOC));
    act(() => result.current.change('aliases', 'New'));
    const pending = start(result.current.save);
    rerender({ ...props, areas: SUB_REGIONS, subRegions: SUB_REGIONS });
    await settle(pending);
    expect(result.current.values).toMatchObject({ subRegionId: '30', subRegionBaseline: '30' });
  });
});

describe('useLocationAdd while an add is out', () => {
  const setup = () => renderHook(() => useLocationAdd({
    refreshLocations: vi.fn().mockResolvedValue(), refreshAreas: vi.fn().mockResolvedValue(),
  }));

  function manual(result) {
    act(() => result.current.enterManually());
    act(() => {
      result.current.set('manualName', 'Spot');
      result.current.set('manualLat', '55');
      result.current.set('manualLon', '-1');
    });
  }

  it('sends one request for two presses in one tick, and ignores changes asked for with them', async () => {
    const { result } = setup();
    manual(result);
    let both;
    act(() => {
      const { current } = result;
      both = [current.submit(), current.submit()];
      current.set('manualName', 'Typed');
      current.setDrivePoint({ name: 'Village', lat: 55, lon: -1 });
      current.changeTypes(['SEASCAPE']);
      current.changeRegion('2');
      current.backToLookup();
    });
    expect(addLocation).toHaveBeenCalledTimes(1);
    expect(result.current.form).toMatchObject({
      manualName: 'Spot', drivePoint: null, locationTypes: ['LANDSCAPE'], regionId: '', manualEntry: true,
    });
    await settle(Promise.all(both));
  });

  it('does not send again while its own lists are still being re-read', async () => {
    const reread = deferred();
    const { result } = renderHook(() => useLocationAdd({
      refreshLocations: () => reread.promise, refreshAreas: vi.fn(),
    }));
    manual(result);
    addLocation.mockResolvedValue({ id: 5 });
    const pending = start(result.current.submit);
    await act(async () => {});
    expect(result.current.pending).toBe(false);

    await act(async () => { expect(await result.current.submit()).toBeNull(); });

    expect(addLocation).toHaveBeenCalledTimes(1);
    await act(async () => { reread.resolve(); await pending; });
  });

  it('lets a second instance send once the first has come back', async () => {
    const first = setup();
    manual(first.result);
    const pending = start(first.result.current.submit);
    first.unmount();
    const second = setup();
    manual(second.result);
    expect(second.result.current.pending).toBe(true);
    await act(async () => { expect(await second.result.current.submit()).toBeNull(); });
    await settle(pending);
    expect(second.result.current.pending).toBe(false);
    addLocation.mockResolvedValue({ id: 5 });
    await act(async () => { await second.result.current.submit(); });
    expect(addLocation).toHaveBeenCalledTimes(2);
  });
});

describe('withSavedBaselines', () => {
  it('takes every baseline from what was sent, not from the form of the moment', () => {
    const sent = {
      ...buildEditValues(LOC, { subRegions: SUB_REGIONS, areasLoaded: true, aliasesByLocation: {} }),
      elevation: '200', floorMetres: '40', floorLat: 1, floorLng: 2, tideLat: '3', tideLng: '4',
      drivePoint: { name: 'Sent', lat: 5, lon: 6 }, regionId: '7', subRegionId: '8', lat: '9', lon: '10',
    };
    const now = {
      ...sent, elevation: '999', floorMetres: '999', tideLat: '99', drivePoint: null, regionId: '99',
      subRegionId: '99', lat: '99', lon: '99',
    };
    expect(withSavedBaselines(now, sent)).toMatchObject({
      elevation: '999',
      elevationBaseline: 200,
      floorBaseline: { metres: 40, lat: 1, lng: 2 },
      tideBaseline: { lat: 3, lng: 4 },
      drivePointBaseline: { name: 'Sent', lat: 5, lon: 6 },
      regionBaseline: '7',
      subRegionBaseline: '8',
      latBaseline: 9,
      lonBaseline: 10,
    });
  });
});
