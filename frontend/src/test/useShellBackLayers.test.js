import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { renderHook } from '@testing-library/react';
import useBackLayer from '../hooks/useBackLayer.js';
import useShellBackLayers from '../hooks/useShellBackLayers.js';

vi.mock('../hooks/useBackLayer.js', () => ({ default: vi.fn() }));

const inputs = (over = {}) => ({
  sheetCard: null,
  openSheetLayer: vi.fn(),
  areaSheet: null,
  setAreaSheet: vi.fn(),
  mapOpen: false,
  mapRoute: null,
  mapView: null,
  closeMap: vi.fn(),
  searchSeed: null,
  setSearchSeed: vi.fn(),
  ...over,
});

/** The four layers of one render, in the order they registered. */
const layersOf = (given) => {
  useBackLayer.mockClear();
  renderHook(() => useShellBackLayers(given));
  return useBackLayer.mock.calls.slice(0, 4).map(([layer]) => layer);
};

beforeEach(() => vi.clearAllMocks());

describe('useShellBackLayers', () => {
  it('registers the spot list, the area sheet, the map view and Find, in that order, all closed', () => {
    const layers = layersOf(inputs());

    expect(layers.map((layer) => layer.open)).toStrictEqual([false, false, false, false]);
    expect(layers.map((layer) => layer.mode)).toStrictEqual([undefined, undefined, 'close', undefined]);
    expect(layers[2].url).toBeUndefined();
    expect(layers[2].activationGated).toBe(false);
  });

  it('opens each from its own state, the empty Find seed included', () => {
    const layers = layersOf(inputs({ sheetCard: {}, areaSheet: {}, searchSeed: '' }));

    expect(layers.map((layer) => layer.open)).toStrictEqual([true, true, false, true]);
  });

  it('gives the map view its address, gated only when the page load opened it', () => {
    const mapRoute = { date: '2026-10-05', eventType: 'SUNSET' };

    const [, , loaded] = layersOf(inputs({ mapOpen: true, mapRoute, mapView: { loadTime: true } }));
    const [, , pressed] = layersOf(inputs({ mapOpen: true, mapRoute, mapView: { loadTime: false } }));

    expect(loaded).toMatchObject({ open: true, url: '#map/2026-10-05/sunset', activationGated: true });
    expect(pressed.activationGated).toBe(false);
  });

  it('closes its own layer and no other on Back', () => {
    const given = inputs();
    const [list, area, map, find] = layersOf(given);

    list.onBack();
    expect(given.openSheetLayer).toHaveBeenCalledWith(null);
    area.onBack();
    expect(given.setAreaSheet).toHaveBeenCalledWith(null);
    map.onBack();
    expect(given.closeMap).toHaveBeenCalledWith();
    find.onBack();
    expect(given.setSearchSeed).toHaveBeenCalledWith(null);
    [given.openSheetLayer, given.setAreaSheet, given.closeMap, given.setSearchSeed]
      .forEach((fn) => expect(fn).toHaveBeenCalledTimes(1));
  });
});
