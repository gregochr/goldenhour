/**
 * The warning fit on a phone with the place sheet up (one-place-card-plan.md section 4), under Leaflet's own maths: at
 * 320x568 the sheet and the chrome can ask for more padding than the frame has, and an unclamped pad turns the fit into
 * the whole world, or maximum zoom with both places off screen.
 */
import { describe, it, expect, afterEach } from 'vitest';
import L from 'leaflet';
import { fitWithinFrame, warnFitFrame } from '../utils/mapDoorPlans.js';

/** The map frame of a 320x568 phone. */
const FRAME = { x: 320, y: 454 };
const POOL = [{ lat: 54.37, lon: -3.11 }, { lat: 54.5, lon: -2.8 }];
let map;

function makeMap() {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: FRAME.x, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: FRAME.y, configurable: true });
  document.body.appendChild(el);
  const made = L.map(el, { zoomAnimation: false, zoomSnap: 0 });
  made.setView([54.5, -1.5], 7, { animate: false });
  return made;
}

afterEach(() => {
  map?.remove();
  map = undefined;
  document.body.innerHTML = '';
});

describe('warnFitFrame with the sheet up at 320x568', () => {
  // 44px of chrome, and a peek bar (74) plus a first view (300) below: 60 + 390 of a 454px frame.
  const frame = () => fitWithinFrame(warnFitFrame(POOL, true, 44, 374, 13), FRAME);

  it('leaves room in the frame for the places', () => {
    const { paddingTopLeft, paddingBottomRight } = frame();
    expect(paddingTopLeft[1] + paddingBottomRight[1]).toBeLessThanOrEqual(FRAME.y * 0.6 + 1e-9);
  });

  it('fits both places on screen at a zoom that reads as the warning\'s area', () => {
    map = makeMap();
    const { points, ...options } = frame();
    map.fitBounds(points, { ...options, animate: false });
    for (const [lat, lon] of points) {
      const point = map.latLngToContainerPoint([lat, lon]);
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(FRAME.x);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(FRAME.y);
    }
    expect(map.getZoom()).toBeGreaterThan(7);
    expect(map.getZoom()).toBeLessThan(13);
  });

  it('is unchanged with no place open and on a frame with no size', () => {
    expect(fitWithinFrame(warnFitFrame(POOL, true, 44, 74, 13), FRAME)).toMatchObject({
      paddingTopLeft: [24, 60], paddingBottomRight: [24, 90],
    });
    expect(fitWithinFrame(warnFitFrame(POOL, true, 44, 374, 13), { x: 0, y: 0 }).paddingBottomRight).toEqual([24, 390]);
    expect(fitWithinFrame(warnFitFrame(POOL, true, 44, 374, 13), undefined).paddingBottomRight).toEqual([24, 390]);
  });

  it('would fit the world, or lose the places, without it', () => {
    map = makeMap();
    const { points, ...options } = warnFitFrame(POOL, true, 44, 374, 13);
    map.fitBounds(points, { ...options, animate: false });
    const onScreen = points.every(([lat, lon]) => {
      const p = map.latLngToContainerPoint([lat, lon]);
      return p.x >= 0 && p.x <= FRAME.x && p.y >= 0 && p.y <= FRAME.y;
    });
    expect(onScreen && map.getZoom() > 7 && map.getZoom() < 13).toBe(false);
  });
});
