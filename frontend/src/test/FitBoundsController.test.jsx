/**
 * `FitBoundsController` — the animated fit for a door's handoff, once per target key, held while the pane is
 * hidden or the container has no box.
 */
import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import { act } from '@testing-library/react';

let fakeMap;
vi.mock('react-leaflet', () => ({
  useMap: () => fakeMap,
}));

import FitBoundsController from '../components/map/camera/FitBoundsController.jsx';
import { makeCameraMap, mountController } from './cameraMapHarness.js';

const mount = mountController(FitBoundsController);

beforeEach(() => {
  fakeMap = makeCameraMap();
});

const POINTS = [[54, -3], [55, -2]];
const TARGET = { key: 'a', points: POINTS };

describe('FitBoundsController', () => {
  it('fits the points once per key with the default padding and the zoom-12 cap, stamping first', () => {
    const order = [];
    const onProgrammaticMove = vi.fn(() => order.push('stamp'));
    fakeMap.fitBounds.mockImplementation(() => order.push('fit'));
    const { update } = mount({ target: TARGET, onProgrammaticMove });

    expect(order).toEqual(['stamp', 'fit']);
    expect(fakeMap.invalidateSize).toHaveBeenCalledWith({ animate: false });
    const [bounds, options] = fakeMap.fitBounds.mock.calls[0];
    expect(bounds.getSouth()).toBe(54);
    expect(bounds.getEast()).toBe(-2);
    expect(options).toEqual({ padding: [60, 60], maxZoom: 12, animate: true });
    update({ target: { ...TARGET } });
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);
    update({ target: { key: 'b', points: POINTS } });
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(2);
  });

  it('does nothing without points, or while inactive, and fits once active', () => {
    const { update } = mount({ target: null });
    update({ target: { key: 'a', points: [] } });
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();

    update({ target: TARGET, active: false });
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
    update({ target: TARGET, active: true });
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('pads the right edge by the docked place panel while it is open', () => {
    mount({ target: TARGET, placePanelOpen: true });

    const options = fakeMap.fitBounds.mock.calls[0][1];
    expect(options.paddingTopLeft).toEqual([60, 60]);
    expect(options.paddingBottomRight[0]).toBeGreaterThan(60);
    expect(options.maxZoom).toBe(12);
    expect(options.animate).toBe(true);
  });

  it('uses a door-supplied frame, adding the panel inset to its right padding', () => {
    const target = {
      key: 'home', points: POINTS, maxZoom: 11, paddingTopLeft: [80, 90], paddingBottomRight: [80, 90],
    };
    mount({ target });
    expect(fakeMap.fitBounds.mock.calls[0][1]).toEqual({
      paddingTopLeft: [80, 90], paddingBottomRight: [80, 90], maxZoom: 11, animate: true,
    });

    fakeMap = makeCameraMap();
    mount({ target, placePanelOpen: true });
    const options = fakeMap.fitBounds.mock.calls[0][1];
    expect(options.paddingBottomRight[0]).toBeGreaterThan(80);
    expect(options.paddingBottomRight[1]).toBe(90);
  });

  it('holds on a 0x0 container, fits on Leaflet resize, and removes its listener on unmount', () => {
    fakeMap.box.clientWidth = 0;
    fakeMap.box.clientHeight = 0;
    const { unmount } = mount({ target: TARGET });
    expect(fakeMap.once).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();

    fakeMap.box.clientWidth = 1000;
    fakeMap.box.clientHeight = 600;
    act(() => fakeMap.fire('resize'));
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);

    unmount();
    expect(fakeMap.off).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('holds on a 0x0 container without crashing when the map cannot listen', () => {
    fakeMap.once = undefined;
    fakeMap.box.clientWidth = 0;
    fakeMap.box.clientHeight = 0;

    expect(() => mount({ target: TARGET })).not.toThrow();
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
  });
});

// The losing order: the door's fit runs while the panel it is about to open is not up yet.
describe('a door about to open the place panel', () => {
  const options = (map) => map.fitBounds.mock.calls[0][1];
  const run = (opensPlace, panelWouldDock) => mount({
    target: { ...TARGET, opensPlace }, placePanelOpen: false, panelWouldDock,
  });

  it('leaves the panel room though the panel is closed', () => {
    run(true, true);

    expect(options(fakeMap).paddingBottomRight[0]).toBeGreaterThan(options(fakeMap).paddingTopLeft[0]);
  });

  it('pads evenly when the door opens no place', () => {
    run(false, true);

    expect(options(fakeMap).padding).toEqual([60, 60]);
  });

  // On a reopen the target arrives while the pane is hidden, where the panel reads as docking.
  it('reads whether the panel would dock when the fit runs, not when the target arrives', () => {
    const target = { ...TARGET, opensPlace: true };
    const { update } = mount({ target, active: false, panelWouldDock: true });

    update({ target, active: true, panelWouldDock: false });

    expect(options(fakeMap).padding).toEqual([60, 60]);
  });

  it('pads evenly when the panel would stack over Ask', () => {
    run(true, false);

    expect(options(fakeMap).padding).toEqual([60, 60]);
  });
});

// A door's own frame: data landing later must not reframe over it.
describe('saying the view is framed', () => {
  const framed = () => fakeMap.fire.mock.calls.filter(([name]) => name === 'wf:viewframed').length;

  it('says so once it has fitted, and not while the fit is held', () => {
    fakeMap.fire = vi.fn();
    const { update } = mount({ target: TARGET, active: false });
    expect(framed()).toBe(0);

    update({ target: TARGET, active: true });

    expect(framed()).toBe(1);
  });

  it('says so for the reader\'s own fit too', () => {
    fakeMap.fire = vi.fn();
    mount({ target: { ...TARGET, readerPick: true }, onTakeView: vi.fn() });
    expect(framed()).toBe(1);
  });
});
