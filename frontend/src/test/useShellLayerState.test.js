import {
  describe, it, expect,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useShellLayerState from '../hooks/useShellLayerState.js';

/** Every state the closer must take down: its name, its setter, a value that opens it and the value that is closed. */
const STATES = [
  ['searchSeed', 'setSearchSeed', '', null],
  ['areaSheet', 'setAreaSheet', { id: 8 }, null],
  ['mastMenuOpen', 'setMastMenuOpen', true, false],
  ['lightPopOpen', 'setLightPopOpen', true, false],
  ['lensSheetOpen', 'setLensSheetOpen', true, false],
  ['askSheetOpen', 'setAskSheetOpen', true, false],
  ['askUpsellFor', 'setAskUpsellFor', 'bar', null],
  ['planPage', 'setPlanPage', '2026-05-10-SUNRISE', null],
];
const SHEET = { sheetKey: 'k', sheetScope: { floorId: 'any' } };

const openEverything = (result) => act(() => {
  STATES.forEach(([, setter, value]) => result.current[setter](value));
  result.current.openSheetLayer(SHEET);
});

const read = (result) => Object.fromEntries(
  [...STATES.map(([name]) => name), 'sheetKey', 'sheetScope'].map((name) => [name, result.current[name]]),
);
const CLOSED = {
  ...Object.fromEntries(STATES.map(([name, , , closed]) => [name, closed])), sheetKey: null, sheetScope: null,
};

describe('useShellLayerState', () => {
  it('starts with every layer closed', () => {
    const { result } = renderHook(() => useShellLayerState());

    expect(read(result)).toStrictEqual(CLOSED);
  });

  it('closes all ten states at once', () => {
    const { result } = renderHook(() => useShellLayerState());
    openEverything(result);
    expect(read(result)).toStrictEqual({
      ...Object.fromEntries(STATES.map(([name, , value]) => [name, value])), ...SHEET,
    });

    act(() => result.current.closeShellLayers());

    expect(read(result)).toStrictEqual(CLOSED);
  });

  it('keeps every setter the same across renders, so effects may hold them', () => {
    const { result } = renderHook(() => useShellLayerState());
    const names = [...STATES.map(([, setter]) => setter), 'openSheetLayer'];
    const first = names.map((name) => result.current[name]);

    openEverything(result);

    names.forEach((name, i) => expect(result.current[name]).toBe(first[i]));
  });

  it('can be closed during render, as the settings edge does', () => {
    let close = false;
    const { result, rerender } = renderHook(() => {
      const layers = useShellLayerState();
      if (close && layers.searchSeed != null) layers.closeShellLayers();
      return layers;
    });
    openEverything(result);
    close = true;

    rerender();

    expect(read(result)).toStrictEqual(CLOSED);
  });
});
