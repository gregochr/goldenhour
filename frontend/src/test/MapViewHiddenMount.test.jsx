/**
 * A Map pane constructed inside a hidden (0x0) panel: MapContainer's opening fit clamps to maxZoom, so
 * `HeatBoundsController` must not adopt it as its baseline. It replays the current framing once the pane is
 * shown and sized, never touches the view while the box is 0x0, and a map that opened sized is unchanged.
 */
import {
  pane, cameraLog, fitArgs, recordingCamera, renderTab, update, fits, LOCATIONS,
} from './mapViewHiddenMocks.jsx';
import { mountCorner, removeCorner } from './mapViewCornerMocks.js';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act } from '@testing-library/react';

/** What the mock Leaflet map measures; flipped between 0x0 (hidden) and a real box per test. */
const size = { w: 0, h: 0 };
/** The Leaflet `resize` listeners the controller holds while it waits for a real box. */
const resizeHandlers = new Set();
const mockMap = {
  eachLayer: () => {},
  getSize: () => ({ x: size.w, y: size.h }),
  getContainer: () => ({ clientWidth: size.w, clientHeight: size.h }),
  getZoom: () => 9,
  once: (evt, fn) => { if (evt === 'resize') resizeHandlers.add(fn); },
  off: (evt, fn) => { if (evt === 'resize') resizeHandlers.delete(fn); },
  addControl: () => {},
  ...recordingCamera,
};

pane.map = mockMap;

beforeEach(() => {
  // `MapSizeSync` mounts for real and ticks `invalidateSize` every 60 ms for 340 ms. Frozen timers keep that
  // background traffic out of `cameraLog`, which must only ever show the controller's own calls.
  vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
  resizeHandlers.clear();
  size.w = 0;
  size.h = 0;
  localStorage.clear();
  cameraLog.length = 0;
  fitArgs.length = 0;
  mountCorner();
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  removeCorner();
  vi.clearAllMocks();
});

const AREA = [[54.3, -3.4], [55.7, -1.3]];

describe('MapView opened inside a hidden tab', () => {
  it('holds while 0x0, then fits the area once when shown and sized, never calling invalidateSize while 0x0', async () => {
    const { rerender } = await renderTab({ panelShown: true });
    expect(fits()).toBe(0);
    await update(rerender, { panelShown: false });
    expect(fits()).toBe(0);
    // Shown but the box is still 0x0 (panelShown only falls on the pane's first ResizeObserver tick).
    await update(rerender, { panelShown: true });
    expect(fits()).toBe(0);
    expect(cameraLog).not.toContain('invalidateSize');

    size.w = 900;
    size.h = 600;
    await update(rerender, { panelShown: false });
    await update(rerender, { panelShown: true });
    expect(fits()).toBe(1);
    expect(fitArgs[0][0]).toEqual(AREA);
    expect(fitArgs[0][1]).toEqual({ padding: [28, 28], animate: false });
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('fitBounds'));

    await update(rerender, { panelShown: false });
    await update(rerender, { panelShown: true });
    expect(fits()).toBe(1);
  });

  it('control: a map that opened sized adopts the opening fit and fits nothing on its first run', async () => {
    size.w = 900;
    size.h = 600;
    const { rerender } = await renderTab({ panelShown: true });
    expect(fits()).toBe(0);
    await update(rerender, { panelShown: false });
    await update(rerender, { panelShown: true });
    expect(fits()).toBe(0);
  });

  it('with no heat field, refits to the catalogue box at 60px padding once shown', async () => {
    const { rerender } = await renderTab({ heat: null, panelShown: false });
    expect(fits()).toBe(0);
    size.w = 900;
    size.h = 600;
    await update(rerender, { heat: null, panelShown: true });
    expect(fits()).toBe(1);
    expect(fitArgs[0][0]).toEqual(LOCATIONS.map((l) => [l.lat, l.lon]));
    expect(fitArgs[0][1]).toEqual({ padding: [60, 60], animate: false });
  });

  it('with panelShown true throughout, a Leaflet resize to a real box fits exactly once (no ResizeObserver flip)', async () => {
    await renderTab({ panelShown: true });
    expect(fits()).toBe(0);
    expect(resizeHandlers.size).toBe(1);

    size.w = 900;
    size.h = 600;
    await act(async () => { [...resizeHandlers].forEach((fn) => fn()); });
    expect(fits()).toBe(1);
    expect(fitArgs[0][0]).toEqual(AREA);
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('fitBounds'));
  });

  it('drops its resize listener on unmount', async () => {
    const { unmount } = await renderTab({ panelShown: true });
    expect(resizeHandlers.size).toBe(1);
    unmount();
    expect(resizeHandlers.size).toBe(0);
  });

  it('a map that opened sized never takes the catalogue fallback when the heat field later disappears', async () => {
    size.w = 900;
    size.h = 600;
    const { rerender } = await renderTab({ panelShown: true });
    await update(rerender, { heat: null, panelShown: true });
    expect(fits()).toBe(0);
  });

  it('a 900x0 box counts as sized: the opening fit is adopted and nothing refits', async () => {
    size.w = 900;
    const { rerender } = await renderTab({ panelShown: true });
    expect(resizeHandlers.size).toBe(0);
    await update(rerender, { panelShown: false });
    await update(rerender, { panelShown: true });
    expect(fits()).toBe(0);
  });
});
