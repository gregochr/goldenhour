import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render,
} from '@testing-library/react';

vi.mock('leaflet', () => {
  const DomUtil = { setPosition: vi.fn() };
  return { default: { DomUtil }, DomUtil };
});

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import L from 'leaflet';
import MapLabels from '../components/map/MapLabels.jsx';
import { setMode } from '../utils/scoreRamp.js';

/**
 * The label layer's lifecycle edges (code-quality-plan.md §4.1): what its hooks do on a map that cannot report a
 * size, an origin or bounds, with a repaint owed when it unmounts, and when a big-seas chip goes under a resting
 * pointer. The ordinary paths are pinned by the other `MapLabels*` suites.
 */

function withMeasuredLabels(width, height) {
  const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => width });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => height });
  return () => {
    if (w) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', w);
    else delete HTMLElement.prototype.offsetWidth;
    if (h) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', h);
    else delete HTMLElement.prototype.offsetHeight;
  };
}

/** A stub map; each `without` entry removes that method, and `over` replaces members. */
function makeMap({ size = { x: 800, y: 500 }, without = [], over = {} } = {}) {
  const handlers = new Map();
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  Object.defineProperty(container, 'offsetWidth', { value: size.x, configurable: true });
  const panes = {};
  const map = {
    getZoom: () => 9,
    getSize: () => size,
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
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) handlers.set(e, (handlers.get(e) || []).filter((x) => x !== fn));
    },
    fire(event, arg) { for (const fn of handlers.get(event) || []) fn(arg); },
    ...over,
  };
  for (const key of without) delete map[key];
  return map;
}

const spot = (name, lat, lng, over = {}) => ({
  name, lat, lng, rid: 'North East', rating: 3, bortleClass: null, driveMinutes: null, ...over,
});
const WHITBY = spot('Whitby', 54.5, -0.6, { rating: 2 });
const SEAS = {
  key: 'bs:9',
  locationId: 9,
  name: 'Pier',
  label: 'Pier',
  lat: 54.9,
  lng: -1.2,
  heightM: 4.3,
  ringed: false,
  day: { windowStart: '2026-12-05T15:30:00Z', windowEnd: '2026-12-05T18:15:00Z', alignedEvent: null },
  structure: {
    waveHeightM: 4.3, waveDirectionDeg: 20, wavePeriodS: 11, facesDeg: 45, hwTime: '2026-12-05T16:58:00Z',
  },
  regionName: 'North East',
  driveMinutes: null,
};

let frames = [];
let restoreMeasure;
let originalRaf;
let originalCancel;
let cancelled;

beforeEach(() => {
  frames = [];
  cancelled = [];
  originalRaf = global.requestAnimationFrame;
  originalCancel = global.cancelAnimationFrame;
  global.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
  global.cancelAnimationFrame = (id) => { cancelled.push(id); frames[id - 1] = null; };
  restoreMeasure = withMeasuredLabels(60, 14);
  setMode('temp');
});

afterEach(() => {
  global.requestAnimationFrame = originalRaf;
  global.cancelAnimationFrame = originalCancel;
  currentMap = null;
  restoreMeasure();
  document.body.innerHTML = '';
  setMode('verdict');
  vi.clearAllMocks();
});

const runFrames = async () => {
  const due = frames;
  frames = [];
  await act(async () => { for (const cb of due) if (cb) cb(); });
};

async function mount(props = {}) {
  let result;
  await act(async () => { result = render(<MapLabels spots={[WHITBY]} {...props} />); });
  await runFrames();
  return result;
}
const layer = () => document.querySelector('[data-testid="map-labels"]');
const chips = () => [...document.querySelectorAll('[data-testid="map-label-chip"]')];

describe('a map that cannot host or size the layer', () => {
  it('draws nothing when the map cannot create a pane', async () => {
    currentMap = makeMap({ over: { createPane: () => null } });
    await mount();
    expect(layer()).toBeNull();
  });

  it('draws nothing when the map has no pane method at all', async () => {
    currentMap = makeMap({ without: ['createPane'] });
    await mount();
    expect(layer()).toBeNull();
  });

  it('draws nothing, and never asks for a size twice, when the map cannot report one', async () => {
    currentMap = makeMap({ without: ['getSize'] });
    await mount();
    expect(layer()).toBeNull();
  });

  it.each([
    ['narrower than 20px', { x: 20, y: 500 }],
    ['shorter than 20px', { x: 800, y: 20 }],
  ])('draws nothing while the frame is %s', async (_label, size) => {
    currentMap = makeMap({ size, over: { getContainer: () => { const c = document.createElement('div'); Object.defineProperty(c, 'offsetWidth', { value: 800 }); return c; } } });
    await mount();
    expect(layer()).toBeNull();
  });

  it('draws once the frame is 21px each way', async () => {
    currentMap = makeMap({ size: { x: 21, y: 21 } });
    await mount();
    expect(layer()).not.toBeNull();
  });

  it('draws nothing for a hidden shell panel, whose container reports no width but a cached size', async () => {
    currentMap = makeMap();
    Object.defineProperty(currentMap.getContainer(), 'offsetWidth', { value: 0, configurable: true });
    await mount();
    expect(layer()).toBeNull();
  });
});

describe('a map missing optional methods', () => {
  it('still draws its chips with no bounds to read, each in view', async () => {
    currentMap = makeMap({ without: ['getBounds'] });
    await mount();
    expect(chips().map((c) => c.getAttribute('aria-label'))).toEqual(['Whitby, 2 star']);
  });

  it('still draws with no way to read the layer origin, and never glues the layer', async () => {
    currentMap = makeMap({ without: ['containerPointToLayerPoint'] });
    await mount();
    expect(chips()).toHaveLength(1);
    expect(L.DomUtil.setPosition).not.toHaveBeenCalled();
  });

  it('glues the layer to a live origin when the paint could not capture one', async () => {
    const origin = { x: 7, y: 9 };
    let calls = 0;
    currentMap = makeMap({
      over: {
        containerPointToLayerPoint: () => { calls += 1; return calls === 1 ? null : origin; },
      },
    });
    await mount();
    expect(L.DomUtil.setPosition).toHaveBeenCalledWith(layer(), origin);
  });

  it('glues the layer to the origin captured at the last paint', async () => {
    currentMap = makeMap();
    await mount();
    expect(L.DomUtil.setPosition).toHaveBeenLastCalledWith(layer(), { x: 0, y: 0 });
  });

  it('subscribes to nothing on a map with no event methods', async () => {
    currentMap = makeMap({ without: ['on', 'off'] });
    await mount();
    expect(chips()).toHaveLength(1);
  });
});

describe('the repaint cadence', () => {
  it('queues one frame for a zoom before the first paint, and only one for a second event', async () => {
    currentMap = makeMap({ size: { x: 10, y: 10 } });
    await mount();
    expect(frames).toHaveLength(0);
    await act(async () => { currentMap.fire('zoom', {}); });
    await act(async () => { currentMap.fire('move', {}); });
    await act(async () => { currentMap.fire('resize'); });
    expect(frames.filter(Boolean)).toHaveLength(1);
  });

  it('cancels the frame it owes when a settle paints at once', async () => {
    currentMap = makeMap({ size: { x: 10, y: 10 } });
    await mount();
    await act(async () => { currentMap.fire('zoom', {}); });
    expect(frames.filter(Boolean)).toHaveLength(1);
    await act(async () => { currentMap.fire('moveend'); });
    expect(cancelled).toEqual([1]);
    expect(frames.filter(Boolean)).toHaveLength(0);
  });

  it('cancels a frame it still owes when the layer unmounts', async () => {
    currentMap = makeMap({ size: { x: 10, y: 10 } });
    const view = await mount();
    await act(async () => { currentMap.fire('zoom', {}); });
    cancelled.length = 0;
    view.unmount();
    expect(cancelled).toEqual([1]);
  });

  it('cancels nothing on unmount when no frame is owed', async () => {
    currentMap = makeMap();
    const view = await mount();
    cancelled.length = 0;
    view.unmount();
    expect(cancelled).toEqual([]);
  });

  it('repaints on a zoom to a new level after the first paint, and not on a pan', async () => {
    let zoom = 9;
    currentMap = makeMap({ over: { getZoom: () => zoom } });
    await mount();
    await act(async () => { currentMap.fire('move', {}); });
    expect(frames.filter(Boolean)).toHaveLength(0);
    await act(async () => { currentMap.fire('zoom', {}); });
    expect(frames.filter(Boolean)).toHaveLength(0);
    zoom = 10;
    await act(async () => { currentMap.fire('zoom', {}); });
    expect(frames.filter(Boolean)).toHaveLength(1);
  });

  it('repaints on a fly frame, a pinch hides the pane, and the settle shows it again', async () => {
    currentMap = makeMap();
    await mount();
    await act(async () => { currentMap.fire('move', { flyTo: true }); });
    expect(frames.filter(Boolean)).toHaveLength(1);
    await runFrames();
    const pane = layer().parentElement;
    await act(async () => { currentMap.fire('zoom', { pinch: true }); });
    expect(pane.classList.contains('invisible')).toBe(true);
    await act(async () => { currentMap.fire('zoomend'); });
    expect(pane.classList.contains('invisible')).toBe(false);
  });
});

describe('the hover cards', () => {
  const hoverSeas = async () => {
    const seas = document.querySelector('[data-kind="big-seas"][data-testid="map-label-chip"]');
    await act(async () => {
      fireEvent.pointerEnter(seas, { pointerType: 'mouse', clientX: 50, clientY: 50 });
    });
  };

  it('forgets a big-seas card once its chip has gone, and does not reopen it when the chip returns', async () => {
    currentMap = makeMap();
    const view = await mount({ bigSeasChips: [SEAS] });
    await hoverSeas();
    expect(document.querySelector('[data-testid="map-label-tip"][data-kind="big-seas"]').textContent).toBe(
      'PierBig seas · 15:30–18:15Waves 4.3 m from NNE, 11 s · faces NE, onshoreNorth East',
    );
    await act(async () => { view.rerender(<MapLabels spots={[WHITBY]} bigSeasChips={[]} />); });
    expect(document.querySelector('[data-testid="map-label-tip"]')).toBeNull();
    await act(async () => { view.rerender(<MapLabels spots={[WHITBY]} bigSeasChips={[SEAS]} />); });
    await runFrames();
    expect(document.querySelector('[data-testid="map-label-tip"]')).toBeNull();
  });
});

describe('a pick pressed with no pick handler', () => {
  it('falls back to selecting the place by name', async () => {
    currentMap = makeMap();
    const onSelect = vi.fn();
    await mount({
      spots: [{
        ...WHITBY,
        askPick: {
          rank: 1, shortWindow: 'Sat AM', rating: 4, verdict: 'WORTH_IT', label: 'Pick 1, Whitby', selected: false,
        },
      }],
      onSelect,
    });
    await act(async () => { chips()[0].click(); });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('Whitby');
  });
});

describe('a place whose Ask pick comes and goes', () => {
  const PICK = {
    rank: 1, shortWindow: 'Sat AM', rating: 4, verdict: 'WORTH_IT', label: 'Pick 1, Whitby', selected: false,
  };
  const tipOpen = () => document.querySelector('[data-testid="map-label-tip"]');

  it('keeps the same button, its focus and a closed tooltip through both flips', async () => {
    currentMap = makeMap();
    const view = await mount({ spots: [WHITBY] });
    const button = chips()[0];
    button.focus();
    expect(document.activeElement).toBe(button);
    expect(tipOpen()).toBeNull();

    await act(async () => { view.rerender(<MapLabels spots={[{ ...WHITBY, askPick: PICK }]} />); });
    expect(chips()[0]).toBe(button);
    expect(button.getAttribute('data-ask')).toBe('pick');
    expect(document.activeElement).toBe(button);
    expect(tipOpen()).toBeNull();

    await act(async () => { view.rerender(<MapLabels spots={[WHITBY]} />); });
    expect(chips()[0]).toBe(button);
    expect(button.hasAttribute('data-ask')).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(tipOpen()).toBeNull();
  });
});
