import { beforeEach, afterEach, vi } from 'vitest';
import { act, render } from '@testing-library/react';

/**
 * Shared harness for the `MapLabels*` suites, which run the label layer against a stubbed Leaflet map. jsdom lays nothing out, so a test stubs every label's size, gives the layer a map that
 * projects at 100 px per degree, and drives Leaflet's rAF-throttled repaint by hand.
 */

/**
 * Stubs every label's measured size: {@code width} x {@code height}, except a region label, which is
 * {@code regionHeight} tall (a warning line makes it 3 or 4 lines). {@code width} may be a function of the element.
 *
 * @returns {function(): void} restores the real descriptors
 */
export function withMeasuredLabels(width, height, regionHeight = height) {
  const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() { return typeof width === 'function' ? width(this) : width; },
  });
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

/**
 * A Leaflet map stub with panes and a working event bus: 800 x 500, zoom 9, projecting at {@code scale} px per degree
 * from (56, -3) unless the test gives its own {@code project}.
 */
export function makeStubMap({
  zoom = 9, size = { x: 800, y: 500 }, scale = 100, project = null, inView = true, width = size.x,
} = {}) {
  const handlers = new Map();
  const panes = {};
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  Object.defineProperty(container, 'offsetWidth', { value: width, configurable: true });
  return {
    zoom,
    handlers,
    panes,
    wrap,
    container,
    getZoom() { return this.zoom; },
    getSize: () => size,
    getContainer: () => container,
    // Read by `radiusFor` (`utils/heatField.js`) whenever a ring's px radius is computed.
    getCenter: () => ({ lat: 55, lng: -2 }),
    getBounds: () => ({ contains: () => inView }),
    latLngToContainerPoint: project ?? (([lat, lng]) => ({ x: (lng + 3) * scale, y: (56 - lat) * scale })),
    containerPointToLayerPoint: (p) => ({ x: p[0], y: p[1] }),
    getPane: (name) => panes[name] || null,
    createPane: (name) => {
      const el = document.createElement('div');
      panes[name] = el;
      container.appendChild(el);
      return el;
    },
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) handlers.set(e, (handlers.get(e) || []).filter((x) => x !== fn));
    },
    fire(event, data) { for (const fn of handlers.get(event) || []) fn(data); },
  };
}

/** The warning suites' map: {@link makeStubMap} at zoom 12. */
export function makeMap({ zoom = 12 } = {}) {
  return makeStubMap({ zoom });
}

/**
 * Replaces requestAnimationFrame with a queue the test drains by hand.
 *
 * {@code run} drains inside {@code act}, {@code flush} without it; {@code queued} is every slot requested since the last drain
 * or {@code clear} (a cancelled one is null), {@code pending} the live ones, and {@code cancelled} the cancelled ids.
 */
export function installFrameQueue() {
  let frames = [];
  const originalRaf = global.requestAnimationFrame;
  const originalCancel = global.cancelAnimationFrame;
  global.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
  const cancelled = [];
  global.cancelAnimationFrame = (id) => { cancelled.push(id); frames[id - 1] = null; };
  const flush = () => {
    const due = frames;
    frames = [];
    for (const cb of due) if (cb) cb();
  };
  return {
    flush,
    cancelled,
    queued: () => [...frames],
    pending: () => frames.filter(Boolean),
    clear: () => { frames = []; },
    run: () => act(async () => { flush(); }),
    restore: () => {
      global.requestAnimationFrame = originalRaf;
      global.cancelAnimationFrame = originalCancel;
    },
  };
}

/** The `leaflet` module stub the label suites mock (`vi.mock('leaflet', ...)`): only `DomUtil.setPosition`. */
export function leafletMock(setPosition = () => {}) {
  const DomUtil = { setPosition };
  return { default: { DomUtil }, DomUtil };
}

/** The map the mocked `useMap` hands the label layer (set by {@link setupLabelHarness}, replaceable by a test). */
export const mapHolder = { current: null };

/** The `react-leaflet` module stub: `useMap` reads {@link mapHolder}. */
export function reactLeafletMock() {
  return { useMap: () => mapHolder.current };
}

/**
 * Registers the label suites' beforeEach/afterEach: a fresh rAF queue per test, and afterwards the real frame
 * functions, label sizes and an empty body. The returned object is live: {@code frames} is the queue and
 * {@code measure(width, height)} stubs every label's size until the test ends.
 */
export function setupFrameHarness() {
  const h = { frames: null, restoreMeasure: null };
  h.measure = (width, height, regionHeight) => {
    h.restoreMeasure?.();
    h.restoreMeasure = withMeasuredLabels(width, height, regionHeight);
  };
  beforeEach(() => {
    h.frames = installFrameQueue();
  });
  afterEach(() => {
    h.frames.restore();
    h.restoreMeasure?.();
    h.restoreMeasure = null;
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });
  return h;
}

/** {@link setupFrameHarness} with 60 x 14 labels and a map at {@code zoom} in {@link mapHolder} for every test. */
export function setupLabelHarness({ zoom = 12 } = {}) {
  const h = setupFrameHarness();
  beforeEach(() => {
    h.measure(60, 14);
    mapHolder.current = makeMap({ zoom });
  });
  afterEach(() => {
    mapHolder.current = null;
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

/** The location chips the layer has drawn. */
export const chips = () => [...document.querySelectorAll('[data-testid="map-label-chip"]')];

/** Whether the layer has hidden a label. */
export const isHidden = (el) => el.style.display === 'none';

// jsdom's PointerEvent honours `pointerType`, which is what the tooltip's guard reads. A real touch
// tap also emits compatibility mouse events (no leave until the next tap), so TOUCH stands for the
// pointer half of that sequence.
export const MOUSE = { pointerType: 'mouse' };
export const TOUCH = { pointerType: 'touch' };

/** A label spot with no drive time or Bortle class; {@code over} replaces any field. */
export const spot = (name, lat, lng, over = {}) => ({
  name, lat, lng, rid: 'North East', rating: 3, bortleClass: null, driveMinutes: null, ...over,
});

/** Three rated places in two regions. */
export const THREE_SPOTS = [
  {
    name: 'Bamburgh', lat: 55.6, lng: -1.7, rid: 'North East', rating: 5, bortleClass: 4, driveMinutes: 90,
  },
  {
    name: 'Whitby', lat: 54.5, lng: -0.6, rid: 'North East', rating: 3, bortleClass: 5, driveMinutes: 120,
  },
  {
    name: 'Buttermere', lat: 54.5, lng: -3.1, rid: 'The Lakes', rating: 4, bortleClass: 3, driveMinutes: null,
  },
];
