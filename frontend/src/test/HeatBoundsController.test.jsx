/**
 * `HeatBoundsController` — the non-animated framing fit, once per nonce/bounds value, held while the pane is
 * hidden or the container has no box.
 */
import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import { StrictMode, useEffect, useRef } from 'react';
import { act, render, renderHook } from '@testing-library/react';
import L from 'leaflet';

let fakeMap;
vi.mock('react-leaflet', () => ({
  useMap: () => fakeMap,
}));

import HeatBoundsController from '../components/map/camera/HeatBoundsController.jsx';
import useViewTaken from '../components/map/camera/useViewTaken.js';
import { makeCameraMap, mountController } from './cameraMapHarness.js';

const mount = mountController(HeatBoundsController);

const BOUNDS = [[50, -3], [52, -1]];
const OTHER = [[54, -4], [56, -2]];
const FALLBACK = [[49, -8], [59, 2]];

beforeEach(() => {
  fakeMap = makeCameraMap({ width: 800, height: 600 });
});

describe('HeatBoundsController', () => {
  it('adopts the opening framing without moving, then re-frames once per new nonce', () => {
    const onProgrammaticMove = vi.fn();
    const { update } = mount({ bounds: BOUNDS, nonce: 0, onProgrammaticMove });
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();

    update({ nonce: 1 });

    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);
    expect(fakeMap.fitBounds).toHaveBeenCalledWith(BOUNDS, { padding: [28, 28], animate: false });
    expect(fakeMap.invalidateSize).toHaveBeenCalledWith({ animate: false });
    update({ nonce: 1 });
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('re-frames when the bounds value changes, but not when only the array identity does', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0 });

    update({ bounds: BOUNDS.map((p) => [...p]) });
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
    update({ bounds: OTHER });
    expect(fakeMap.fitBounds).toHaveBeenCalledWith(OTHER, { padding: [28, 28], animate: false });
  });

  it('stamps the programmatic move before it moves the camera, and honours a custom padding', () => {
    const order = [];
    const onProgrammaticMove = vi.fn(() => order.push('stamp'));
    fakeMap.fitBounds.mockImplementation(() => order.push('fit'));
    const { update } = mount({ bounds: BOUNDS, nonce: 0, onProgrammaticMove, padding: [40, 40] });

    update({ nonce: 1 });

    expect(order).toEqual(['stamp', 'fit']);
    expect(fakeMap.fitBounds).toHaveBeenCalledWith(BOUNDS, { padding: [40, 40], animate: false });
  });

  it('pads the right edge by the docked place panel while it is open', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, placePanelOpen: true });

    update({ nonce: 1 });

    const options = fakeMap.fitBounds.mock.calls[0][1];
    expect(options.paddingTopLeft).toEqual([28, 28]);
    expect(options.paddingBottomRight[0]).toBeGreaterThan(28);
    expect(options.animate).toBe(false);
  });

  it('holds a change while inactive and replays it once active', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, active: false });

    update({ nonce: 1 });
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
    update({ nonce: 1, active: true });

    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('holds on a 0x0 container, wakes on Leaflet resize, and removes its listener on unmount', () => {
    const { update, unmount } = mount({ bounds: BOUNDS, nonce: 0 });
    fakeMap.box.clientWidth = 0;
    fakeMap.box.clientHeight = 0;

    update({ nonce: 1 });
    expect(fakeMap.once).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();

    fakeMap.box.clientWidth = 800;
    fakeMap.box.clientHeight = 600;
    act(() => fakeMap.fire('resize'));
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);

    fakeMap.box.clientWidth = 0;
    fakeMap.box.clientHeight = 0;
    update({ nonce: 2 });
    unmount();
    expect(fakeMap.off).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('holds on a 0x0 container without crashing when the map cannot listen', () => {
    fakeMap = { ...makeCameraMap({ width: 800, height: 600 }), once: undefined };
    const { update } = mount({ bounds: BOUNDS, nonce: 0 });
    fakeMap.box.clientWidth = 0;
    fakeMap.box.clientHeight = 0;

    update({ nonce: 1 });

    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
  });

  it('does not adopt a map opened at 0x0: the first sized pass fits the current bounds', () => {
    fakeMap = makeCameraMap({ width: 0, height: 0 });
    mount({ bounds: BOUNDS, nonce: 0, onProgrammaticMove: vi.fn() });
    expect(fakeMap.once).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();

    fakeMap.box.clientWidth = 800;
    fakeMap.box.clientHeight = 600;
    act(() => fakeMap.fire('resize'));

    expect(fakeMap.fitBounds).toHaveBeenCalledWith(BOUNDS, { padding: [28, 28], animate: false });
  });

  it('refits the catalogue box when opened unsized and there is no heat field', () => {
    fakeMap = makeCameraMap({ width: 0, height: 0 });
    const onProgrammaticMove = vi.fn();
    mount({ bounds: null, nonce: 0, fallbackBounds: FALLBACK, onProgrammaticMove });

    fakeMap.box.clientWidth = 800;
    fakeMap.box.clientHeight = 600;
    act(() => fakeMap.fire('resize'));

    expect(onProgrammaticMove).toHaveBeenCalledTimes(1);
    expect(fakeMap.fitBounds).toHaveBeenCalledWith(FALLBACK, { padding: [60, 60], animate: false });
  });

  it('does nothing for a missing heat field once the opening was sized, or with no fallback', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, fallbackBounds: FALLBACK });
    update({ bounds: null, nonce: 1 });
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();

    fakeMap = makeCameraMap({ width: 0, height: 0 });
    mount({ bounds: null, nonce: 0 });
    fakeMap.box.clientWidth = 800;
    fakeMap.box.clientHeight = 600;
    act(() => fakeMap.fire('resize'));
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
  });

  it('tolerates a map with no fitBounds or no size', () => {
    fakeMap = { getContainer: () => ({ clientWidth: 5, clientHeight: 5 }) };
    const { update } = mount({ bounds: BOUNDS, nonce: 0 });

    expect(() => update({ nonce: 1 })).not.toThrow();
  });
});

// The phone's place sheet and the docked panel bring a hidden place out with `panBy` (`usePlacePan`). That is the app's
// own move: data landing after it must still reframe, as it would have without the pan.
describe('a place surface\'s own pan', () => {
  it.each([
    ['inside the frame', [0, 120]],
    ['further than the frame', [0, 900]],
  ])('does not take the view, %s', (_, offset) => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true });
    document.body.appendChild(el);
    const map = L.map(el, { zoomAnimation: false, fadeAnimation: false });
    map.setView([54.5, -1.5], 7, { animate: false });
    const moved = vi.fn();
    map.on('moveend', moved);
    const { result, unmount } = renderHook(() => useViewTaken(map));

    act(() => { map.panBy(offset, { animate: false }); });

    expect(moved).toHaveBeenCalled();
    expect(result.current.current).toBe(false);
    unmount();
    map.remove();
    el.remove();
  });
});

// Data landing (drive times, a poll) changes the box with nothing asked for; once the view has been taken it stays.
describe('a box that changes after the view was taken', () => {
  const THIRD = [[53, -2], [54, -1]];
  const fits = () => fakeMap.fitBounds.mock.calls.length;
  let listeners;
  let element;
  const handlers = (name) => [...(listeners.get(name) ?? [])];
  // Events and a real element for the container: the shared fake map has neither.
  beforeEach(() => {
    listeners = new Map();
    element = document.createElement('div');
    Object.defineProperties(element, {
      clientWidth: { get: () => 800 }, clientHeight: { get: () => 600 },
    });
    fakeMap.getContainer = () => element;
    fakeMap.on = (name, fn) => listeners.set(name, (listeners.get(name) ?? new Set()).add(fn));
    fakeMap.off = (name, fn) => listeners.get(name)?.delete(fn);
  });
  const fire = (name) => act(() => handlers(name).forEach((fn) => fn()));
  /** A mounted controller on its opening framing, with one of the app's own moves stamped until {@code until}. */
  const opened = (until = 0) => mount({ bounds: BOUNDS, nonce: 0, ownMoveUntil: [{ current: until }] });

  it('refits when nothing took the view', () => {
    const { update } = opened();
    update({ bounds: OTHER });
    expect(fits()).toBe(1);
  });

  it.each([
    ['Ask or a reframe of the reader', 'wf:viewtaken'],
    ['a drag', 'dragstart'],
    ['a zoom of the reader', 'zoomstart'],
  ])('stays after %s', (_, event) => {
    const { update } = opened();
    fire(event);
    update({ bounds: OTHER });
    expect(fits()).toBe(0);
  });

  it('refits after a zoom of the app\'s own', () => {
    const { update } = opened(Date.now() + 60_000);
    fire('zoomstart');
    update({ bounds: OTHER });
    expect(fits()).toBe(1);
  });

  const press = (key) => act(() => { element.dispatchEvent(new KeyboardEvent('keydown', { key })); });

  it.each(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])('stays after an %s pan', (key) => {
    const { update } = opened();
    press(key);
    update({ bounds: OTHER });
    expect(fits()).toBe(0);
  });

  it('refits after another key', () => {
    const { update } = opened();
    press('Tab');
    update({ bounds: THIRD });
    expect(fits()).toBe(1);
  });

  it('stops listening for keys once it is gone', () => {
    const { result, unmount } = renderHook(() => useViewTaken(fakeMap));
    unmount();
    press('ArrowLeft');
    expect(result.current.current).toBe(false);
  });

  it('counts a zoom inside any one live stamp as the app\'s own', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, ownMoveUntil: [{ current: 0 }, { current: Date.now() + 60_000 }] });
    fire('zoomstart');
    update({ bounds: OTHER });
    expect(fits()).toBe(1);
  });

  it('stays after a door or Find has framed the view', () => {
    const { update } = opened();
    fire('wf:viewframed');
    update({ bounds: OTHER });
    expect(fits()).toBe(0);
  });

  it('does not count its own fit as a framed view: late data still completes it', () => {
    fakeMap.fire = vi.fn((name) => handlers(name).forEach((fn) => fn()));
    const { update } = opened();
    update({ nonce: 1 });
    update({ nonce: 1, bounds: OTHER });
    expect(fits()).toBe(2);
  });

  it('fits a press, and a reader\'s own change, after a framed view', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, readerMark: 'home|0' });
    fire('wf:viewframed');
    update({ nonce: 1 });
    expect(fits()).toBe(1);

    fire('wf:viewframed');
    update({ nonce: 1, readerMark: 'home|1', bounds: OTHER });
    expect(fits()).toBe(2);
  });

  it('stays after each tapped place, a new door between them clearing the first', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, doorNonce: 1, tappedMark: 0 });
    update({ doorNonce: 1, tappedMark: 1 });
    update({ doorNonce: 1, tappedMark: 1, bounds: OTHER });
    expect(fits()).toBe(0);

    update({ doorNonce: 2, tappedMark: 1, bounds: THIRD });
    expect(fits()).toBe(1);

    update({ doorNonce: 2, tappedMark: 2, bounds: THIRD });
    update({ doorNonce: 2, tappedMark: 2, bounds: OTHER });
    expect(fits()).toBe(1);
  });

  // The first handoff of a page load is nonce 0, which is a door like any other.
  it('completes the framing for a door whose nonce is 0', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, doorNonce: null });
    fire('wf:viewframed');
    update({ doorNonce: 0, bounds: OTHER });
    expect(fits()).toBe(1);
  });

  // StrictMode runs the mount effects twice; a sibling's frame lands between the two passes.
  it('keeps a frame made on mount under StrictMode', () => {
    function Frames() {
      const done = useRef(false);
      useEffect(() => {
        if (done.current) return;
        done.current = true;
        fire('wf:viewframed');
      }, []);
      return null;
    }
    const tree = (bounds) => (
      <StrictMode>
        <HeatBoundsController bounds={bounds} nonce={0} doorNonce={1} readerMark="home|0" />
        <Frames />
      </StrictMode>
    );
    const { rerender } = render(tree(BOUNDS));
    const before = fits();
    rerender(tree(OTHER));
    expect(fits()).toBe(before);
  });

  it('keeps what was taken when the door is withdrawn', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, doorNonce: 1 });
    fire('wf:viewframed');
    update({ doorNonce: null });
    update({ doorNonce: null, bounds: OTHER });
    expect(fits()).toBe(0);
  });

  // A door press is one press: the box that lands after it, once the view is taken, is data again.
  it('stays when data lands after a press and a later take', () => {
    const { update } = opened();
    update({ nonce: 1 });
    fire('wf:viewtaken');
    update({ nonce: 1, bounds: OTHER });
    expect(fits()).toBe(1);
  });

  it('does not replay a box it has adopted, even after the reader\'s own change', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, readerMark: 'home|0' });
    fire('dragstart');
    update({ bounds: OTHER });
    update({ bounds: OTHER, readerMark: 'home|1' });
    update({ bounds: OTHER, readerMark: 'home|1', active: false });
    update({ bounds: OTHER, readerMark: 'home|1', active: true });
    expect(fits()).toBe(0);
  });

  it('fits a press, and the data that lands after it', () => {
    const { update } = opened();
    fire('dragstart');
    update({ nonce: 1 });
    expect(fits()).toBe(1);
    update({ nonce: 1, bounds: OTHER });
    expect(fits()).toBe(2);
  });

  it('fits a region jump whose nonce repeats the scope nonce', () => {
    const { update } = opened();
    fire('dragstart');
    update({ bounds: OTHER, padding: [40, 40] });
    expect(fits()).toBe(1);
  });

  it('does not count its own reframe of the reader as a taken view', () => {
    const onTakeView = vi.fn();
    fakeMap.fire = vi.fn((name) => handlers(name).forEach((fn) => fn()));
    const { update } = opened();
    update({ nonce: 1, onTakeView });
    update({ nonce: 1, onTakeView, bounds: OTHER });
    expect(fits()).toBe(2);
  });

  it('keeps a taken view after a jump dropped in place: the drop asked for its frame, so later data is no press', () => {
    const jumped = { bounds: OTHER, nonce: 1, padding: [40, 40], jumpStanding: true, keepViewMark: 0 };
    const dropped = { bounds: BOUNDS, nonce: 0, padding: [28, 28], jumpStanding: false, keepViewMark: 1 };
    const { update } = mount(jumped);
    update(dropped);
    fire('dragstart');
    fakeMap.fitBounds.mockClear();
    update({ ...dropped, bounds: FALLBACK });
    expect(fits()).toBe(0);
  });

  it('refits a change the reader made: a new mark clears what took the view', () => {
    const { update } = mount({ bounds: BOUNDS, nonce: 0, readerMark: 'home|0' });
    fire('dragstart');
    update({ readerMark: 'home|1' });
    expect(fits()).toBe(0);
    update({ readerMark: 'home|1', bounds: OTHER });
    expect(fits()).toBe(1);
  });
});

// A door applies before the controller mounts (react-leaflet draws the map's children a commit after the map), so a
// jump can be standing at the first run while `MapContainer` opened on the area box.
describe('HeatBoundsController: a jump already standing at the first run', () => {
  const jump = () => ({ bounds: OTHER, nonce: 1, padding: [40, 40], jumpStanding: true });

  it.each([['plain', false], ['StrictMode', true]])('is framed, once (%s)', (_name, strict) => {
    const props = jump();
    render(strict
      ? <StrictMode><HeatBoundsController {...props} /></StrictMode>
      : <HeatBoundsController {...props} />);
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);
    expect(fakeMap.fitBounds).toHaveBeenCalledWith(OTHER, { padding: [40, 40], animate: false });
  });

  it('is not read from the padding: [40, 40] with no jump standing is the baseline', () => {
    mount({ ...jump(), jumpStanding: false });
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
  });

  it('is held while the pane is hidden, then framed', () => {
    const { update } = mount({ ...jump(), active: false });
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
    update({ active: true });
    expect(fakeMap.fitBounds).toHaveBeenCalledTimes(1);
  });
});

// A door drops a jump and frames for itself: the box that follows (the scope's own) is adopted, once.
describe('HeatBoundsController: a jump dropped in place', () => {
  const standing = { bounds: OTHER, nonce: 1, padding: [40, 40], jumpStanding: true, keepViewMark: 0 };
  const dropped = { bounds: BOUNDS, nonce: 0, padding: [28, 28], jumpStanding: false, keepViewMark: 1 };
  const fitted = () => fakeMap.fitBounds.mock.calls.map(([box]) => box);

  it.each([['plain', false], ['StrictMode', true]])('does not fit; the next press does (%s)', (_name, strict) => {
    const wrap = (props) => (strict
      ? <StrictMode><HeatBoundsController {...props} /></StrictMode>
      : <HeatBoundsController {...props} />);
    const view = render(wrap(standing));
    fakeMap.fitBounds.mockClear();

    view.rerender(wrap(dropped));
    expect(fitted()).toEqual([]);

    view.rerender(wrap({ ...dropped, nonce: 2 }));
    expect(fitted()).toEqual([BOUNDS]);
  });

  it('is used up by the drop: late area bounds afterwards are framed', () => {
    const { update } = mount(standing);
    fakeMap.fitBounds.mockClear();
    update(dropped);
    update({ ...dropped, bounds: FALLBACK });
    expect(fitted()).toEqual([FALLBACK]);
  });

  it('is used up even when the drop leaves the box as it was', () => {
    const { update } = mount(standing);
    fakeMap.fitBounds.mockClear();
    update({ keepViewMark: 1 });
    update({ keepViewMark: 1, bounds: FALLBACK });
    expect(fitted()).toEqual([FALLBACK]);
  });

  it('is adopted while the pane is hidden: nothing replays when it is shown', () => {
    const { update } = mount(standing);
    fakeMap.fitBounds.mockClear();
    update({ active: false });
    update({ ...dropped, active: false });
    update({ ...dropped, active: true });
    expect(fitted()).toEqual([]);
  });

  it('does not take away the opening fit of a map still waiting for a size', () => {
    fakeMap = makeCameraMap({ width: 0, height: 0 });
    const { update } = mount({ ...standing, active: false });
    update({ ...dropped, active: false });
    fakeMap = Object.assign(fakeMap, { getSize: () => ({ x: 800, y: 600 }) });
    fakeMap.getContainer = () => ({ clientWidth: 800, clientHeight: 600 });
    update({ ...dropped, active: true });
    expect(fitted()).toEqual([BOUNDS]);
  });
});
