import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import KeepPlaceClear, { SHAPE_SETTLE_MS } from '../components/map/KeepPlaceClear.jsx';
import { installViewport, resetViewport } from './askViewport.js';

const held = vi.hoisted(() => ({ map: null }));
vi.mock('react-leaflet', () => ({ useMap: () => held.map }));

/**
 * The place kept on the clear map across a change of the window's shape (foldable-layout-plan.md §6): brought back when
 * it was clear before and is not after, never for an ordinary resize or a map the reader had panned away. jsdom has no
 * layout, so the frame, the card and the place's pixel are stated; the real geometry is `foldable.spec.js`'s.
 */

const PLACE = { name: 'Example Castle', lat: 55, lon: -1 };

function makeMap() {
  const handlers = {};
  const container = document.createElement('div');
  Object.defineProperty(container, 'offsetWidth', { value: 400, configurable: true });
  container.getBoundingClientRect = () => ({ left: 0, top: 0 });
  const map = {
    point: { x: 200, y: 100 },
    size: { x: 400, y: 600 },
    getContainer: () => container,
    getSize: () => map.size,
    latLngToContainerPoint: () => map.point,
    invalidateSize: vi.fn(),
    panBy: vi.fn(([x, y]) => { map.point = { x: map.point.x - x, y: map.point.y - y }; map.fire('moveend'); }),
    on: (names, fn) => names.split(' ').forEach((n) => { (handlers[n] ??= new Set()).add(fn); }),
    off: (names, fn) => names.split(' ').forEach((n) => handlers[n]?.delete(fn)),
    fire: (name) => [...(handlers[name] ?? [])].forEach((fn) => fn()),
  };
  return map;
}

/** The place card as the layout in force draws it: the phone's sheet by its top, or the panel by its left edge. */
function card({ variant = 'card', view = 'first', top = 300, left = 300 } = {}) {
  document.querySelector('[data-testid="map-callout"]')?.remove();
  const node = document.createElement('div');
  node.setAttribute('data-testid', 'map-callout');
  node.setAttribute('data-variant', variant);
  node.setAttribute('data-view', view);
  node.getBoundingClientRect = () => ({ top, left });
  document.body.appendChild(node);
}

let viewport;
let onMove;
beforeEach(() => {
  vi.useFakeTimers();
  viewport = installViewport(382, 580);
  held.map = makeMap();
  onMove = vi.fn();
  card();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetViewport();
  vi.useRealTimers();
});

const draw = (place = PLACE) => {
  const view = render(<KeepPlaceClear place={place} onMove={onMove} />);
  act(() => { held.map.fire('moveend'); });
  return view;
};
const settle = () => act(() => { vi.advanceTimersByTime(SHAPE_SETTLE_MS); });
const resize = (width, height) => act(() => {
  viewport.resize(width, undefined, height);
  window.dispatchEvent(new Event('resize'));
});

describe('across a change of shape', () => {
  it('brings a place the new layout covers back above the card', () => {
    draw();
    resize(669, 867);
    card({ top: 150 });
    held.map.point = { x: 200, y: 268 };
    settle();
    expect(onMove).toHaveBeenCalled();
    expect(held.map.point.y).toBeLessThanOrEqual(150 - 26);
  });

  it('brings it clear of the docked panel, and back again when a late size change moves it', () => {
    draw();
    resize(951, 585);
    card({ variant: 'panel', left: 200 });
    held.map.point = { x: 390, y: 100 };
    settle();
    expect(held.map.point.x).toBeLessThanOrEqual(200 - 26);
    held.map.point = { x: 390, y: 100 };
    settle();
    expect(held.map.point.x).toBeLessThanOrEqual(200 - 26);
    expect(held.map.panBy).toHaveBeenCalledTimes(2);
    settle();
    expect(held.map.panBy).toHaveBeenCalledTimes(2);
  });

  it('judges a full view by where the first view would stand', () => {
    draw();
    resize(669, 867);
    card({ view: 'full', top: 0 });
    held.map.point = { x: 200, y: 580 };
    settle();
    expect(held.map.point.y).toBeLessThan(600 - 340);
  });

  it('gives a warned full view the taller floor, and a window that is not split the sheet’s own cap', () => {
    draw();
    resize(669, 690);
    card({ view: 'full', top: 0 });
    document.querySelector('[data-testid="map-callout"]').innerHTML = '<div data-testid="map-callout-warnings"></div>';
    held.map.point = { x: 200, y: 580 };
    settle();
    expect(held.map.point.y).toBeLessThan(600 - 74 - 340);
    settle();
    resize(382, 580);
    card({ view: 'full', top: 0 });
    held.map.point = { x: 200, y: 580 };
    settle();
    expect(held.map.point.y).toBeLessThan(600 - 340);
  });

  it.each([
    ['split', 669, 690, 600 - 74 - 380],
    ['not split', 382, 640, 600 - 380],
  ])('gives a full view the floor the stylesheet raises (%s)', (_name, width, height, clearTop) => {
    draw();
    resize(width, height);
    card({ view: 'full', top: 0 });
    document.querySelector('[data-testid="map-callout"]').style.setProperty('--wf-psheet-roomy', '380px');
    held.map.point = { x: 200, y: 580 };
    settle();
    expect(held.map.point.y).toBeLessThan(clearTop);
  });

  it('moves nothing while the map is hidden', () => {
    draw();
    Object.defineProperty(held.map.getContainer(), 'offsetWidth', { value: 0, configurable: true });
    resize(669, 867);
    held.map.point = { x: -80, y: 100 };
    settle();
    expect(held.map.panBy).not.toHaveBeenCalled();
  });

  it('counts a place a fraction of a pixel out, where the clear area is a single line, as clear', () => {
    // The card's top leaves no band under the margin, so the one clear height is its top less the margin.
    card({ top: 40 });
    held.map.point = { x: 200, y: 14.1 };
    draw();
    resize(669, 867);
    card({ top: 300 });
    held.map.point = { x: 200, y: 500 };
    settle();
    expect(onMove).toHaveBeenCalled();
    expect(held.map.point.y).toBeLessThanOrEqual(300 - 26);
  });

  it('leaves a place the reader had panned away', () => {
    draw();
    held.map.point = { x: -80, y: 100 };
    act(() => { held.map.fire('moveend'); });
    resize(669, 867);
    settle();
    expect(held.map.panBy).not.toHaveBeenCalled();
  });

  it('drops what is owed when the reader takes the map', () => {
    draw();
    resize(669, 867);
    held.map.point = { x: -80, y: 100 };
    act(() => { held.map.fire('dragstart'); });
    settle();
    expect(held.map.panBy).not.toHaveBeenCalled();
  });

  it('never pulls back a place panned away during the settle, at the next fold either', () => {
    draw();
    resize(669, 867);
    act(() => { held.map.fire('dragstart'); });
    held.map.point = { x: -80, y: 100 };
    act(() => { held.map.fire('moveend'); });
    settle();
    resize(951, 585);
    card({ variant: 'panel', left: 200 });
    settle();
    expect(held.map.panBy).not.toHaveBeenCalled();
  });

  it('moves nothing on an ordinary resize, or with no place or no card', () => {
    const view = draw();
    resize(382, 540);
    held.map.point = { x: -80, y: 100 };
    settle();
    expect(held.map.panBy).not.toHaveBeenCalled();
    document.querySelector('[data-testid="map-callout"]').remove();
    resize(669, 867);
    settle();
    view.rerender(<KeepPlaceClear place={null} />);
    resize(382, 580);
    settle();
    expect(held.map.panBy).not.toHaveBeenCalled();
  });

  it('does nothing on a map that cannot report', () => {
    held.map = {};
    expect(() => render(<KeepPlaceClear place={PLACE} />)).not.toThrow();
  });
});
