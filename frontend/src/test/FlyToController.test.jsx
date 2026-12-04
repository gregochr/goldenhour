/**
 * `FlyToController` — flies to a lat/lon target once, held while the pane is hidden or the container has no box.
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import { render, act } from '@testing-library/react';
import { placePanelWidth } from '../utils/mapCallout.js';

let fakeMap;
vi.mock('react-leaflet', () => ({
  useMap: () => fakeMap,
}));

import FlyToController from '../components/map/camera/FlyToController.jsx';

function makeMap(zoom = 8) {
  const listeners = {};
  const box = { clientWidth: 1000, clientHeight: 600 };
  return {
    box,
    getSize: () => ({ x: box.clientWidth, y: box.clientHeight }),
    getContainer: () => box,
    getZoom: () => zoom,
    flyTo: vi.fn(),
    invalidateSize: vi.fn(),
    project: vi.fn(() => ({ x: 100, y: 200 })),
    unproject: vi.fn(() => [9, 9]),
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
  const view = render(<FlyToController {...props} />);
  return {
    ...view,
    update: (next) => view.rerender(<FlyToController {...props} {...next} />),
  };
}

const TARGET = { lat: 54.5, lon: -3.1 };

describe('FlyToController', () => {
  it('flies once to the target at no less than zoom 11, stamping first', () => {
    const order = [];
    const onProgrammaticMove = vi.fn(() => order.push('stamp'));
    fakeMap.flyTo.mockImplementation(() => order.push('fly'));
    const { update } = mount({ target: TARGET, onProgrammaticMove });

    expect(order).toEqual(['stamp', 'fly']);
    expect(fakeMap.invalidateSize).toHaveBeenCalledWith({ animate: false });
    expect(fakeMap.flyTo).toHaveBeenCalledWith([54.5, -3.1], 11);
    update({ target: TARGET });
    expect(fakeMap.flyTo).toHaveBeenCalledTimes(1);
  });

  it('keeps a closer zoom, and flies again for a new target', () => {
    fakeMap = makeMap(13);
    const { update } = mount({ target: TARGET });
    expect(fakeMap.flyTo).toHaveBeenCalledWith([54.5, -3.1], 13);

    update({ target: { lat: 1, lon: 2 } });
    expect(fakeMap.flyTo).toHaveBeenCalledTimes(2);
  });

  it('does nothing without a target, or while inactive, and flies once active', () => {
    const { update } = mount({ target: null });
    expect(fakeMap.flyTo).not.toHaveBeenCalled();

    update({ target: TARGET, active: false });
    expect(fakeMap.flyTo).not.toHaveBeenCalled();
    update({ target: TARGET, active: true });
    expect(fakeMap.flyTo).toHaveBeenCalledTimes(1);
  });

  it('aims half the docked panel width to the right of the place while the panel is open', () => {
    mount({ target: TARGET, placePanelOpen: true });

    expect(fakeMap.project).toHaveBeenCalledWith([54.5, -3.1], 11);
    expect(fakeMap.unproject).toHaveBeenCalledWith([100 + placePanelWidth(1000) / 2, 200], 11);
    expect(fakeMap.flyTo).toHaveBeenCalledWith([9, 9], 11);
  });

  it('flies to the place itself when the panel is open on a map that cannot project', () => {
    fakeMap.project = undefined;
    mount({ target: TARGET, placePanelOpen: true });

    expect(fakeMap.flyTo).toHaveBeenCalledWith([54.5, -3.1], 11);
  });

  it('reports the flight true, then false on moveend', () => {
    const onFlightChange = vi.fn();
    mount({ target: TARGET, onFlightChange });

    expect(onFlightChange).toHaveBeenCalledTimes(1);
    expect(onFlightChange).toHaveBeenLastCalledWith(true);
    fakeMap.fire('moveend');
    expect(onFlightChange).toHaveBeenLastCalledWith(false);
  });

  it('reports the flight over at once when the map cannot listen', () => {
    fakeMap.once = undefined;
    const onFlightChange = vi.fn();
    mount({ target: TARGET, onFlightChange });

    expect(onFlightChange.mock.calls).toEqual([[true], [false]]);
  });

  it('holds on a 0x0 container, flies on Leaflet resize, and removes its listener on unmount', () => {
    fakeMap.box.clientWidth = 0;
    fakeMap.box.clientHeight = 0;
    const { unmount } = mount({ target: TARGET });
    expect(fakeMap.once).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(fakeMap.flyTo).not.toHaveBeenCalled();

    fakeMap.box.clientWidth = 1000;
    fakeMap.box.clientHeight = 600;
    act(() => fakeMap.fire('resize'));
    expect(fakeMap.flyTo).toHaveBeenCalledTimes(1);

    unmount();
    expect(fakeMap.off).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('holds on a 0x0 container without crashing when the map cannot listen', () => {
    fakeMap.once = undefined;
    fakeMap.box.clientWidth = 0;
    fakeMap.box.clientHeight = 0;

    expect(() => mount({ target: TARGET })).not.toThrow();
    expect(fakeMap.flyTo).not.toHaveBeenCalled();
  });
});
