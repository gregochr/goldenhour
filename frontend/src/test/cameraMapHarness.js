import React from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';

/**
 * Shared harness for the map camera controller suites (`HeatBoundsController`, `FitBoundsController`,
 * `FlyToController`): a fake Leaflet map and a `mount` helper. Each suite keeps its own
 * `vi.mock('react-leaflet', ...)` and `let fakeMap`, because Vitest hoists the mock per file.
 */

/**
 * A fake Leaflet map with a mutable container box, a one-shot listener table and every camera method
 * the controllers call (extra methods a controller never calls are harmless).
 *
 * @param {{width?: number, height?: number, zoom?: number}} [options] container box size and current zoom
 * @returns {object} the fake map; `box` is the mutable container, `fire(ev)` runs and clears a `once` listener
 */
export function makeCameraMap({ width = 1000, height = 600, zoom = 8 } = {}) {
  const listeners = {};
  const box = { clientWidth: width, clientHeight: height };
  return {
    box,
    getSize: () => ({ x: box.clientWidth, y: box.clientHeight }),
    getContainer: () => box,
    getZoom: () => zoom,
    fitBounds: vi.fn(),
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

/**
 * Builds the `mount(props)` helper for a controller component.
 *
 * @param {Function} Component the controller under test
 * @returns {Function} `mount(props)` returning the render result plus `update(next)`, which rerenders with
 *          `{...props, ...next}`
 */
export function mountController(Component) {
  return function mount(props) {
    const view = render(React.createElement(Component, props));
    return {
      ...view,
      update: (next) => view.rerender(React.createElement(Component, { ...props, ...next })),
    };
  };
}
