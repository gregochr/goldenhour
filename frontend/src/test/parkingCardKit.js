/** The map stub both parking suites stand a real place card on. */
import { vi } from 'vitest';

/** A measured 1000x600 map with a fixed pin, attached to the document. */
export function makeMap() {
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  Object.defineProperty(container, 'offsetWidth', { value: 1000, configurable: true });
  return {
    getContainer: () => container,
    getSize: () => ({ x: 1000, y: 600 }),
    latLngToContainerPoint: () => ({ x: 300, y: 300 }),
    getZoom: () => 9,
    panBy() {},
    flyTo() {},
    on() {},
    off() {},
  };
}

/** Stubs `ResizeObserver`, which jsdom lacks; `vi.unstubAllGlobals` undoes it. */
export function stubResizeObserver() {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}

    disconnect() {}
  });
}
