import { beforeEach, afterEach, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { setMode } from '../utils/scoreRamp.js';

/**
 * Shared harness for the `MapLabels` suites that run the label layer against a stubbed Leaflet map (the warning lens's
 * and the region warning lines'). jsdom lays nothing out, so a test stubs every label's size, gives the layer a map that
 * projects at 100 px per degree, and drives Leaflet's rAF-throttled repaint by hand.
 */

/**
 * Stubs every label's measured size: {@code width} x {@code height}, except a region label, which is
 * {@code regionHeight} tall (a warning line makes it 3 or 4 lines).
 *
 * @returns {function(): void} restores the real descriptors
 */
export function withMeasuredLabels(width, height, regionHeight = height) {
  const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => width });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() { return this.getAttribute('data-testid') === 'map-label-region' ? regionHeight : height; },
  });
  return () => {
    if (w) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', w);
    else delete HTMLElement.prototype.offsetWidth;
    if (h) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', h);
    else delete HTMLElement.prototype.offsetHeight;
  };
}

/** A Leaflet map stub, 800 x 500, projecting at 100 px per degree, with panes. */
export function makeMap({ zoom = 12 } = {}) {
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  Object.defineProperty(container, 'offsetWidth', { value: 800, configurable: true });
  const panes = {};
  return {
    getZoom: () => zoom,
    getSize: () => ({ x: 800, y: 500 }),
    getContainer: () => container,
    getCenter: () => ({ lat: 55, lng: -2 }),
    getBounds: () => ({ contains: () => true }),
    latLngToContainerPoint: ([lat, lng]) => ({ x: (lng + 3) * 100, y: (56 - lat) * 100 }),
    containerPointToLayerPoint: (p) => ({ x: p[0], y: p[1] }),
    getPane: (name) => panes[name] || null,
    createPane: (name) => {
      const el = document.createElement('div');
      panes[name] = el;
      container.appendChild(el);
      return el;
    },
    on: () => {},
    off: () => {},
  };
}

/**
 * Replaces requestAnimationFrame with a queue the test drains by hand.
 *
 * @returns {{run: function(): Promise<void>, restore: function(): void}}
 */
export function installFrameQueue() {
  let frames = [];
  const originalRaf = global.requestAnimationFrame;
  const originalCancel = global.cancelAnimationFrame;
  global.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
  global.cancelAnimationFrame = (id) => { frames[id - 1] = null; };
  return {
    run: () => act(async () => {
      const due = frames;
      frames = [];
      for (const cb of due) if (cb) cb();
    }),
    restore: () => {
      global.requestAnimationFrame = originalRaf;
      global.cancelAnimationFrame = originalCancel;
    },
  };
}

/** The `leaflet` module stub both suites mock (`vi.mock('leaflet', ...)`): only `DomUtil.setPosition`. */
export function leafletMock() {
  const DomUtil = { setPosition: () => {} };
  return { default: { DomUtil }, DomUtil };
}

/** The map the mocked `useMap` hands the label layer (set by {@link setupLabelHarness}, replaceable by a test). */
export const mapHolder = { current: null };

/** The `react-leaflet` module stub: `useMap` reads {@link mapHolder}. */
export function reactLeafletMock() {
  return { useMap: () => mapHolder.current };
}

/**
 * Registers the beforeEach/afterEach both label suites share: a rAF queue, 60 x 14 label sizes, the temperature ramp and
 * a map at {@code zoom}; undone after each test. The returned object is live: {@code frames} drains the queue and
 * {@code restoreMeasure} undoes (and may be replaced with) a size stub.
 */
export function setupLabelHarness({ zoom = 12 } = {}) {
  const h = { frames: null, restoreMeasure: null };
  beforeEach(() => {
    h.frames = installFrameQueue();
    setMode('temp');
    h.restoreMeasure = withMeasuredLabels(60, 14);
    mapHolder.current = makeMap({ zoom });
  });
  afterEach(() => {
    h.frames.restore();
    mapHolder.current = null;
    h.restoreMeasure();
    document.body.innerHTML = '';
    setMode('verdict');
    vi.clearAllMocks();
  });
  return h;
}

/** Renders {@code ui} and runs the layer's first repaint. */
export async function renderLabels(h, ui) {
  let result;
  await act(async () => { result = render(ui); });
  await h.frames.run();
  return result;
}
