/**
 * `cameraGeometry` — the pure helpers the map's camera controllers and the azimuth lines share.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  panelPx, containerIsUnsized, sunLinePoints, HOME_AND_PLACE_MAX_ZOOM,
  homeAndPlacePadding, destinationPoint, holdUntilResize, fitAndAnnounce, CAMERA_FIT_EVENT,
  VIEW_TAKEN_EVENT, fitUnderWay,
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

describe('homeAndPlacePadding', () => {
  it('uses the phone insets on mobile', () => {
    expect(homeAndPlacePadding(true)).toEqual({ paddingTopLeft: [48, 90], paddingBottomRight: [48, 150] });
  });

  it('keeps the phone\'s door clear of a place sheet, with a 24px margin', () => {
    expect(homeAndPlacePadding(true, 420, 700).paddingBottomRight).toEqual([48, 444]);
  });

  it('never asks for more than the frame can give, and never less than the bare inset', () => {
    expect(homeAndPlacePadding(true, 600, 700).paddingBottomRight).toEqual([48, 550]);
    expect(homeAndPlacePadding(true, 420, 200).paddingBottomRight).toEqual([48, 150]);
    expect(homeAndPlacePadding(true, 20, 700).paddingBottomRight).toEqual([48, 150]);
  });

  it('ignores a sheet off the phone: there is none', () => {
    expect(homeAndPlacePadding(false, 420, 700).paddingBottomRight).toEqual([80, 90]);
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

  it('drops the announcement once the Ask camera takes the view, and the next fit announces again', () => {
    vi.useFakeTimers();
    const map = fakeMap();
    fitAndAnnounce(map, () => {});
    map.fire('moveend');
    map.fire(VIEW_TAKEN_EVENT);
    map.fire('moveend');
    vi.advanceTimersByTime(5000);
    expect(map.fire).not.toHaveBeenCalledWith(CAMERA_FIT_EVENT);
    expect([map.handlers.moveend.size, map.handlers[VIEW_TAKEN_EVENT].size]).toEqual([0, 0]);

    fitAndAnnounce(map, () => {});
    map.fire('moveend');
    vi.advanceTimersByTime(500);
    expect(map.fire).toHaveBeenCalledWith(CAMERA_FIT_EVENT);
    vi.useRealTimers();
  });

  it('counts a fit as under way until it has settled, was taken over, or moved nothing', () => {
    vi.useFakeTimers();
    const map = fakeMap();
    const seen = () => fitUnderWay(map);
    let during;
    expect(seen()).toBe(false);

    fitAndAnnounce(map, () => { during = seen(); });
    fitAndAnnounce(map, () => {});
    map.fire('moveend');
    vi.advanceTimersByTime(60);
    expect([during, seen()]).toEqual([true, true]);
    vi.advanceTimersByTime(500);
    expect(seen()).toBe(false);

    fitAndAnnounce(map, () => {});
    map.fire(VIEW_TAKEN_EVENT);
    expect(seen()).toBe(false);

    fitAndAnnounce(map, () => {});
    vi.advanceTimersByTime(5000);
    expect(seen()).toBe(false);
    vi.useRealTimers();
  });

  it('announces a fit whose last move ends just short of the give-up time', () => {
    vi.useFakeTimers();
    const map = fakeMap();
    fitAndAnnounce(map, () => {});
    vi.advanceTimersByTime(2950);
    map.fire('moveend');
    vi.advanceTimersByTime(500);
    expect(map.fire).toHaveBeenCalledWith(CAMERA_FIT_EVENT);
    vi.useRealTimers();
  });

  it('still gives up on a camera that starts moving again and never ends', () => {
    vi.useFakeTimers();
    const map = fakeMap();
    fitAndAnnounce(map, () => {});
    map.fire('moveend');
    map.fire('movestart');
    vi.advanceTimersByTime(5000);
    expect([fitUnderWay(map), map.handlers.moveend.size]).toEqual([false, 0]);
    vi.useRealTimers();
  });

  it('stays under way until the last of two overlapping fits is done', () => {
    vi.useFakeTimers();
    const map = fakeMap();
    fitAndAnnounce(map, () => {});
    vi.advanceTimersByTime(1000);
    fitAndAnnounce(map, () => {});
    vi.advanceTimersByTime(2500);
    expect(fitUnderWay(map)).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(fitUnderWay(map)).toBe(false);
    vi.useRealTimers();
  });

  it('still runs the fit on a map that cannot listen', () => {
    const fit = vi.fn();
    fitAndAnnounce({}, fit);
    expect(fit).toHaveBeenCalledTimes(1);
  });
});

describe('sunLinePoints', () => {
  const RAD = Math.PI / 180;
  const haversineKm = ([lat1, lon1], [lat2, lon2]) => {
    const h = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2
      + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  };
  /** Web Mercator, in radians: x east, y north. */
  const mercator = ([lat, lon]) => [lon * RAD, Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))];
  /** The bearing a reader sees on screen from one point to the next, degrees clockwise from up. */
  const screenBearing = (from, to) => {
    const [x1, y1] = mercator(from);
    const [x2, y2] = mercator(to);
    return (Math.atan2(x2 - x1, y2 - y1) / RAD + 360) % 360;
  };

  it('starts at the place and reaches 2500 km from it', () => {
    const points = sunLinePoints(55, -2.3, 130);

    expect(points[0]).toEqual([55, -2.3]);
    expect(haversineKm(points[0], points[points.length - 1])).toBeCloseTo(2500, 3);
  });

  it('is sampled every 25 km', () => {
    const points = sunLinePoints(55, -2.3, 230);

    expect(points).toHaveLength(101);
    points.slice(1).forEach((point, i) => expect(haversineKm(points[i], point)).toBeCloseTo(25, 3));
  });

  it.each([
    ['sunrise', 130, 1],
    ['sunset', 230, -1],
  ])('leaves the place on screen along the %s azimuth %d', (_, azimuth, eastwards) => {
    const points = sunLinePoints(55, -2.3, azimuth);

    expect(Math.abs(screenBearing(points[0], points[1]) - azimuth)).toBeLessThan(0.2);
    // Longitude keeps heading the same way the whole length, with no wrap.
    points.slice(1).forEach((point, i) => expect((point[1] - points[i][1]) * eastwards).toBeGreaterThan(0));
  });
});
