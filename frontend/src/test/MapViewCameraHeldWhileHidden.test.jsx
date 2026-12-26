/**
 * The Map pane is mounted once and only hidden between visits, so Leaflet caches a 0x0 size. A door's
 * camera move made before it re-measures zooms to the cap (NaN -> Infinity -> `maxZoom`). The three
 * door controllers (`FitBoundsController`, `FlyToController`, `HeatBoundsController`) therefore hold
 * their move while `panelShown` is false and re-measure (`invalidateSize`) right before moving.
 *
 * The harness is a trimmed copy of `MapViewPlanHandoff.test.jsx`'s: a stable recording map, so the
 * order of `invalidateSize` / `fitBounds` / `flyTo` can be asserted.
 */
import {
  pane, cameraLog, fitArgs, recordingCamera, renderTab, update, fits, TODAY, FAR,
} from './mapViewHiddenMocks.jsx';
import { mountCorner, removeCorner } from './mapViewCornerMocks.js';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act } from '@testing-library/react';

/** The box Leaflet's container reports; `{clientWidth: 0, clientHeight: 0}` is a pane mounted behind `hidden`. */
let containerBox = { clientHeight: 500 };
/** The `resize` listeners the controllers registered with `map.once`, fired by `fireResize`. */
const resizeListeners = [];
const fireResize = () => resizeListeners.splice(0).forEach((fn) => fn());
const mockMap = {
  eachLayer: () => {},
  getContainer: () => containerBox,
  getZoom: () => 9,
  once: (event, fn) => { if (event === 'resize') resizeListeners.push(fn); },
  off: (event, fn) => {
    const at = resizeListeners.indexOf(fn);
    if (event === 'resize' && at >= 0) resizeListeners.splice(at, 1);
  },
  addControl: () => {},
  ...recordingCamera,
};

pane.map = mockMap;

const DOOR_BASE = {
  source: 'plan', eventType: 'SUNSET', date: TODAY, region: null,
  minRating: null, limitMinutes: null, locationName: null,
};
const PINS = [[55.61, -1.71], [54.45, -3.0]];

const flies = () => cameraLog.filter((c) => c === 'flyTo').length;

beforeEach(() => {
  pane.phone = false;
  localStorage.clear();
  cameraLog.length = 0;
  fitArgs.length = 0;
  containerBox = { clientHeight: 500 };
  resizeListeners.length = 0;
  mountCorner();
});

afterEach(() => {
  localStorage.clear();
  removeCorner();
  vi.clearAllMocks();
});

describe('MapView door camera - held while the Map pane is hidden', () => {
  it('a focusPoints fit waits for panelShown, re-measures first, then fits once with the door options', async () => {
    const door = { ...DOOR_BASE, focusPoints: PINS, nonce: 1 };
    const { rerender } = await renderTab({ planHandoff: door, panelShown: false });
    expect(fits()).toBe(0);

    cameraLog.length = 0;
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);
    expect(fitArgs[0][0].points).toEqual(PINS);
    expect(fitArgs[0][1]).toEqual({ padding: [60, 60], maxZoom: 12, animate: false });
    expect(cameraLog.indexOf('invalidateSize')).toBeGreaterThanOrEqual(0);
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('fitBounds'));
  });

  it('a pane visible throughout fits once; a plain rerender or hide/show with the same nonce does not refit', async () => {
    const door = { ...DOOR_BASE, focusPoints: PINS, nonce: 1 };
    const { rerender } = await renderTab({ planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);

    await update(rerender, { planHandoff: door, panelShown: true });
    await update(rerender, { planHandoff: door, panelShown: false });
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);
  });

  it('a door arriving while hidden fits on return, and a repeat door (new nonce) fits again', async () => {
    const { rerender } = await renderTab({ planHandoff: null, panelShown: false });
    await update(rerender, { planHandoff: { ...DOOR_BASE, focusPoints: PINS, nonce: 1 }, panelShown: false });
    expect(fits()).toBe(0);
    await update(rerender, { planHandoff: { ...DOOR_BASE, focusPoints: PINS, nonce: 1 }, panelShown: true });
    expect(fits()).toBe(1);
    await update(rerender, { planHandoff: { ...DOOR_BASE, focusPoints: PINS, nonce: 2 }, panelShown: true });
    expect(fits()).toBe(2);
  });

  it('the hold follows panelShown, not paneVisible: window blur alone does not hold a fit', async () => {
    await renderTab({
      planHandoff: { ...DOOR_BASE, focusPoints: PINS, nonce: 1 },
      panelShown: true,
      paneVisible: false,
    });
    expect(fits()).toBe(1);
  });

  it('a locationName door flies only once the pane is shown, after a re-measure', async () => {
    const door = { ...DOOR_BASE, locationName: 'Near', nonce: 1 };
    const { rerender } = await renderTab({ planHandoff: door, panelShown: false });
    expect(flies()).toBe(0);

    cameraLog.length = 0;
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(flies()).toBe(1);
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('flyTo'));
  });

  it('a region jump (HeatBoundsController) made while hidden fits only on becoming shown, once', async () => {
    const { rerender } = await renderTab({ planHandoff: null, panelShown: false });
    expect(fits()).toBe(0);

    const door = { ...DOOR_BASE, region: 'Lake District', nonce: 1 };
    await update(rerender, { planHandoff: door, panelShown: false });
    expect(fits()).toBe(0);

    cameraLog.length = 0;
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('fitBounds'));
    expect(fitArgs.at(-1)[1].animate).toBe(false);

    await update(rerender, { planHandoff: door, panelShown: false });
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);
  });

  it('a pane mounted behind `hidden` is panelShown (true) but 0x0: a focusPoints fit holds, then fits once on resize', async () => {
    containerBox = { clientWidth: 0, clientHeight: 0 };
    const door = { ...DOOR_BASE, focusPoints: PINS, nonce: 1 };
    await renderTab({ planHandoff: door, panelShown: true });
    expect(fits()).toBe(0);
    expect(resizeListeners.length).toBeGreaterThan(0);

    containerBox = { clientWidth: 1200, clientHeight: 600 };
    cameraLog.length = 0;
    await act(async () => { fireResize(); });
    expect(fits()).toBe(1);
    expect(fitArgs[0][0].points).toEqual(PINS);
    expect(fitArgs[0][1]).toEqual({ padding: [60, 60], maxZoom: 12, animate: false });
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('fitBounds'));

    await act(async () => { fireResize(); });
    expect(fits()).toBe(1);
  });

  it('a pane mounted behind `hidden` but panelShown: a locationName fly holds, then flies once on resize', async () => {
    containerBox = { clientWidth: 0, clientHeight: 0 };
    const door = { ...DOOR_BASE, locationName: 'Near', nonce: 1 };
    await renderTab({ planHandoff: door, panelShown: true });
    expect(flies()).toBe(0);

    containerBox = { clientWidth: 1200, clientHeight: 600 };
    await act(async () => { fireResize(); });
    expect(flies()).toBe(1);
    await act(async () => { fireResize(); });
    expect(flies()).toBe(1);
  });

  describe('a window door frames home and its best place (frame: home-and-place)', () => {
    const HOME = { lat: 55.0, lon: -1.6 };
    /** The fits made by the door's `FitBoundsController` (a `{points}` bounds), not the heat field's. */
    const doorFits = () => fitArgs.filter(([bounds]) => bounds?.points);
    const framed = { ...DOOR_BASE, locationName: 'Far', frame: 'home-and-place' };

    it('fits [home, place] with maxZoom 11 and the door insets, and does not fly', async () => {
      await renderTab({ planHandoff: { ...framed, nonce: 1 }, homeCoords: HOME });
      expect(doorFits()).toHaveLength(1);
      expect(flies()).toBe(0);
      expect(doorFits()[0][0].points).toEqual([[55.0, -1.6], [FAR.lat, FAR.lon]]);
      expect(doorFits()[0][1]).toEqual({
        paddingTopLeft: [80, 90], paddingBottomRight: [80, 90], maxZoom: 11, animate: false,
      });
    });

    it('uses the phone insets (clear of the 74px peek sheet) on a phone', async () => {
      pane.phone = true;
      await renderTab({ planHandoff: { ...framed, nonce: 1 }, homeCoords: HOME });
      expect(doorFits()).toHaveLength(1);
      expect(doorFits()[0][1]).toEqual({
        paddingTopLeft: [48, 90], paddingBottomRight: [48, 150], maxZoom: 11, animate: false,
      });
    });

    it('holds at 0x0 and fits once on resize', async () => {
      containerBox = { clientWidth: 0, clientHeight: 0 };
      await renderTab({ planHandoff: { ...framed, nonce: 1 }, homeCoords: HOME });
      expect(doorFits()).toHaveLength(0);
      containerBox = { clientWidth: 1200, clientHeight: 600 };
      await act(async () => { fireResize(); });
      expect(doorFits()).toHaveLength(1);
      expect(doorFits()[0][1].maxZoom).toBe(11);
    });

    it('flies to the place when there is no home coordinate', async () => {
      await renderTab({ planHandoff: { ...framed, nonce: 1 }, homeCoords: null });
      expect(doorFits()).toHaveLength(0);
      expect(flies()).toBe(1);
    });

    it('flies to the place under an away origin, which draws no home', async () => {
      await renderTab({
        planHandoff: { ...framed, nonce: 1 },
        homeCoords: HOME,
        origin: { id: 7, name: 'Lake District', baseName: 'Keswick' },
      });
      expect(doorFits()).toHaveLength(0);
      expect(flies()).toBe(1);
    });

    it('a place door without the frame still flies, even with a home', async () => {
      await renderTab({ planHandoff: { ...DOOR_BASE, locationName: 'Near', nonce: 1 }, homeCoords: HOME });
      expect(doorFits()).toHaveLength(0);
      expect(flies()).toBe(1);
    });
  });
});

// The map's first frame is not animated: a CSS zoom left pending there would finish after the Ask camera's flight.
describe('MapView — the door waiting when the map first mounted jumps, a later one animates', () => {
  const NEXT = [[55.0, -2.0], [54.0, -2.5]];
  const animateOf = (points) => fitArgs.find(([b]) => JSON.stringify(b.points) === JSON.stringify(points))[1].animate;
  const door = (focusPoints, nonce) => ({ ...DOOR_BASE, focusPoints, nonce });

  it('jumps for the mount door and animates the door after it', async () => {
    const { rerender } = await renderTab({ planHandoff: door(PINS, 1) });
    expect(animateOf(PINS)).toBe(false);

    await update(rerender, { planHandoff: door(NEXT, 2) });

    expect(animateOf(NEXT)).toBe(true);
  });

  it('animates the first door on a map that mounted without one', async () => {
    const { rerender } = await renderTab({});

    await update(rerender, { planHandoff: door(PINS, 1) });

    expect(animateOf(PINS)).toBe(true);
  });
});
