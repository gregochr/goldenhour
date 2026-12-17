/**
 * `cameraGeometry` — the pure helpers the map's camera controllers and the azimuth lines share.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  panelPx, containerIsUnsized, lineKmForZoom, ZOOM_TO_LINE_KM, HOME_AND_PLACE_MAX_ZOOM,
  homeAndPlacePadding, destinationPoint, holdUntilResize, fitAndAnnounce, CAMERA_FIT_EVENT,
} from '../components/map/camera/cameraGeometry.js';

describe('panelPx', () => {
  it('is 0 while the panel is closed', () => {
    expect(panelPx({ getSize: () => ({ x: 1000 }) }, false)).toBe(0);
  });

  it('is the panel width (capped, or half a narrow map) while open', () => {
    expect(panelPx({ getSize: () => ({ x: 1000 }) }, true)).toBeGreaterThan(0);
    expect(panelPx({ getSize: () => ({ x: 400 }) }, true)).toBe(200);
  });

  it('is 0 for an unsized or size-less map', () => {
    expect(panelPx({ getSize: () => ({ x: 0 }) }, true)).toBe(0);
    expect(panelPx({}, true)).toBe(0);
    expect(panelPx(null, true)).toBe(0);
  });
});

describe('containerIsUnsized', () => {
  it('is true only for a 0x0 container', () => {
    expect(containerIsUnsized({ getContainer: () => ({ clientWidth: 0, clientHeight: 0 }) })).toBe(true);
    expect(containerIsUnsized({ getContainer: () => ({ clientWidth: 5, clientHeight: 0 }) })).toBe(false);
    expect(containerIsUnsized({ getContainer: () => ({ clientWidth: 0, clientHeight: 5 }) })).toBe(false);
  });

  it('reads a size-less test map as sized', () => {
    expect(containerIsUnsized({})).toBe(false);
    expect(containerIsUnsized({ getContainer: () => ({}) })).toBe(false);
    expect(containerIsUnsized(null)).toBe(false);
  });
});

describe('lineKmForZoom', () => {
  it('clamps to the longest line at or below the lowest zoom', () => {
    expect(lineKmForZoom(7)).toBe(200);
    expect(lineKmForZoom(3)).toBe(200);
  });

  it('clamps to the shortest line at or above the highest zoom', () => {
    expect(lineKmForZoom(14)).toBe(5);
    expect(lineKmForZoom(18)).toBe(5);
  });

  it('is the table value on a whole zoom and interpolates between', () => {
    expect(lineKmForZoom(10)).toBe(ZOOM_TO_LINE_KM[10]);
    expect(lineKmForZoom(10.5)).toBe(55);
    expect(lineKmForZoom(12.25)).toBeCloseTo(17.5);
  });

  it('falls back to 50 when a neighbouring level is missing', () => {
    expect(lineKmForZoom(Number.NaN)).toBe(50);
  });
});

describe('homeAndPlacePadding', () => {
  it('uses the phone insets on mobile', () => {
    expect(homeAndPlacePadding(true)).toEqual({ paddingTopLeft: [48, 90], paddingBottomRight: [48, 150] });
  });

  it('uses the wider insets elsewhere', () => {
    expect(homeAndPlacePadding(false)).toEqual({ paddingTopLeft: [80, 90], paddingBottomRight: [80, 90] });
    expect(HOME_AND_PLACE_MAX_ZOOM).toBe(11);
  });
});

describe('destinationPoint', () => {
  it('goes due north along a meridian', () => {
    const [lat, lon] = destinationPoint(50, 0, 0, 111.195);
    expect(lat).toBeCloseTo(51, 2);
    expect(lon).toBeCloseTo(0, 5);
  });

  it('goes due east along the equator', () => {
    const [lat, lon] = destinationPoint(0, 0, 90, 111.195);
    expect(lat).toBeCloseTo(0, 5);
    expect(lon).toBeCloseTo(1, 2);
  });

  it('stays put for a zero distance', () => {
    const [lat, lon] = destinationPoint(54.5, -3.1, 123, 0);
    expect(lat).toBeCloseTo(54.5, 8);
    expect(lon).toBeCloseTo(-3.1, 8);
  });
});

describe('holdUntilResize', () => {
  it('wakes the controller once on resize and its cleanup removes the listener', () => {
    let wake;
    const map = { once: vi.fn((ev, fn) => { wake = fn; }), off: vi.fn() };
    const setSizeTick = vi.fn();

    const cleanup = holdUntilResize(map, setSizeTick);
    wake();
    cleanup();

    expect(map.once).toHaveBeenCalledWith('resize', wake);
    expect(setSizeTick).toHaveBeenCalledTimes(1);
    expect(setSizeTick.mock.calls[0][0](4)).toBe(5);
    expect(map.off).toHaveBeenCalledWith('resize', wake);
  });

  it('holds nothing on a map that cannot listen', () => {
    expect(holdUntilResize({}, vi.fn())).toBeUndefined();
    expect(holdUntilResize(null, vi.fn())).toBeUndefined();
  });
});

describe('fitAndAnnounce', () => {
  /** A map that records its listeners and lets a test fire them. */
  function fakeMap() {
    const handlers = {};
    return {
      handlers,
      on: (name, fn) => { (handlers[name] ||= new Set()).add(fn); },
      off: (name, fn) => { handlers[name]?.delete(fn); },
      fire: vi.fn((name) => { [...(handlers[name] ?? [])].forEach((fn) => fn()); }),
    };
  }

  it('runs the fit, and announces once the camera has gone quiet after the LAST move', () => {
    vi.useFakeTimers();
    const map = fakeMap();
    const fit = vi.fn();
    fitAndAnnounce(map, fit);
    expect(fit).toHaveBeenCalledTimes(1);
    map.fire('moveend');
    map.fire('movestart');
    vi.advanceTimersByTime(500);
    expect(map.fire).not.toHaveBeenCalledWith(CAMERA_FIT_EVENT);
    map.fire('moveend');
    vi.advanceTimersByTime(500);
    expect(map.fire).toHaveBeenCalledWith(CAMERA_FIT_EVENT);
    expect(map.handlers.moveend.size).toBe(0);
    vi.useRealTimers();
  });

  it('announces nothing for a fit that moved nothing, and lets its listeners go', () => {
    vi.useFakeTimers();
    const map = fakeMap();
    fitAndAnnounce(map, () => {});
    vi.advanceTimersByTime(5000);
    expect(map.fire).not.toHaveBeenCalledWith(CAMERA_FIT_EVENT);
    expect(map.handlers.moveend.size).toBe(0);
    vi.useRealTimers();
  });

  it('still runs the fit on a map that cannot listen', () => {
    const fit = vi.fn();
    fitAndAnnounce({}, fit);
    expect(fit).toHaveBeenCalledTimes(1);
  });
});
