/**
 * `HeatBoundsController` — the non-animated framing fit, once per nonce/bounds value, held while the pane is
 * hidden or the container has no box.
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import { render, act } from '@testing-library/react';

let fakeMap;
vi.mock('react-leaflet', () => ({
  useMap: () => fakeMap,
}));

import HeatBoundsController from '../components/map/camera/HeatBoundsController.jsx';

const BOUNDS = [[50, -3], [52, -1]];
const OTHER = [[54, -4], [56, -2]];
const FALLBACK = [[49, -8], [59, 2]];

function makeMap(size = { w: 800, h: 600 }) {
  const listeners = {};
  const box = { clientWidth: size.w, clientHeight: size.h };
  return {
    box,
    getSize: () => ({ x: box.clientWidth, y: box.clientHeight }),
    getContainer: () => box,
    fitBounds: vi.fn(),
    invalidateSize: vi.fn(),
    once: vi.fn((ev, fn) => { listeners[ev] = fn; }),
    off: vi.fn((ev, fn) => { if (listeners[ev] === fn) delete listeners[ev]; }),
    fire(ev) {
      const fn = listeners[ev];
      delete listeners[ev];
      if (fn) fn();
    },
  };
}

beforeEach(() => {
  fakeMap = makeMap();
});

function mount(props) {
  const view = render(<HeatBoundsController {...props} />);
  return {
    ...view,
    update: (next) => view.rerender(<HeatBoundsController {...props} {...next} />),
  };
}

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
    fakeMap = { ...makeMap(), once: undefined };
    const { update } = mount({ bounds: BOUNDS, nonce: 0 });
    fakeMap.box.clientWidth = 0;
    fakeMap.box.clientHeight = 0;

    update({ nonce: 1 });

    expect(fakeMap.fitBounds).not.toHaveBeenCalled();
  });

  it('does not adopt a map opened at 0x0: the first sized pass fits the current bounds', () => {
    fakeMap = makeMap({ w: 0, h: 0 });
    mount({ bounds: BOUNDS, nonce: 0, onProgrammaticMove: vi.fn() });
    expect(fakeMap.once).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(fakeMap.fitBounds).not.toHaveBeenCalled();

    fakeMap.box.clientWidth = 800;
    fakeMap.box.clientHeight = 600;
    act(() => fakeMap.fire('resize'));

    expect(fakeMap.fitBounds).toHaveBeenCalledWith(BOUNDS, { padding: [28, 28], animate: false });
  });

  it('refits the catalogue box when opened unsized and there is no heat field', () => {
    fakeMap = makeMap({ w: 0, h: 0 });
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

    fakeMap = makeMap({ w: 0, h: 0 });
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
