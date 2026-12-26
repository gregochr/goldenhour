/**
 * The Leaflet map stubs and per-test setup the `MapCallout*` suites share. No mocks here: each suite keeps its own
 * `vi.mock` of `react-leaflet` and hands it the map built here.
 */
import { vi } from 'vitest';
import { withMeasuredLayout } from './measuredLayoutKit.js';

/** The container needs a wrapper that is not `<body>`: the card portals into the container's parent. */
function mountContainer() {
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  return container;
}

const stubMap = (container, latLngToContainerPoint) => ({
  getSize: () => ({ x: 800, y: 500 }),
  getContainer: () => container,
  latLngToContainerPoint,
  panInside() {},
  flyTo() {},
  on() {},
  off() {},
});

/** A map that projects each latitude/longitude, at zoom 9 in an 800px-wide container. */
export function makeCalloutMap() {
  const container = mountContainer();
  Object.defineProperty(container, 'offsetWidth', { value: 800, configurable: true });
  return {
    ...stubMap(container, ([lat, lng]) => ({ x: (lng + 3) * 100, y: (56 - lat) * 100 })),
    zoom: 9,
    getZoom() { return this.zoom; },
  };
}

/** A map that puts every point at (300, 200). */
export function makeStillMap() {
  return { ...stubMap(mountContainer(), () => ({ x: 300, y: 200 })), getZoom: () => 9 };
}

/**
 * Fixes `Date` at {@code now}, holds animation frames (never run), gives the card a measured size and builds a map.
 *
 * @returns {{map: object, restore: function(): void}} `restore` undoes all of it and empties the body
 */
export function setUpCallout(now) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const originalRaf = global.requestAnimationFrame;
  const originalCancel = global.cancelAnimationFrame;
  let frames = 0;
  global.requestAnimationFrame = () => { frames += 1; return frames; };
  global.cancelAnimationFrame = () => {};
  const map = makeCalloutMap();
  const restoreLayout = withMeasuredLayout(286, 260);
  return {
    map,
    restore() {
      restoreLayout();
      vi.useRealTimers();
      global.requestAnimationFrame = originalRaf;
      global.cancelAnimationFrame = originalCancel;
      document.body.innerHTML = '';
    },
  };
}
