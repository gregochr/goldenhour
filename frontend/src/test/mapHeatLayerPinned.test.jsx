import React, { StrictMode } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render } from '@testing-library/react';
import { installFrameQueue, makeMap, recordingContext } from './heatLayerHarness.js';
import { setFakeTheme } from './themeFakes.js';
import { paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';
import { AURORA_BLOOM, AURORA_RAMP } from '../utils/auroraRamp.js';
import { ASK_HEAT_DIM } from '../utils/askCamera.js';
import MapHeatLayer from '../components/MapHeatLayer.jsx';

/**
 * The exact contract of the Leaflet heat host: the whole options object handed to `drawTiles` (absent keys included),
 * the number of repaints each kind of event costs, the order of the canvas calls, and what is torn down on unmount.
 */

const spies = vi.hoisted(() => ({
  log: [], draws: [], land: null, loads: [], masks: { path: null, invalidations: 0 },
}));

vi.mock('../hooks/useTheme.js', async () => (await import('./themeFakes.js')).fakeUseThemeModule());
vi.mock('leaflet', () => {
  const DomUtil = {
    setPosition: (el, pos) => { spies.log.push(['setPosition', pos, el.style.transform]); },
    setTransform: (el, offset, scale) => {
      spies.log.push(['setTransform2d', offset, scale]);
      el.style.transform = `scale(${scale})`;
    },
  };
  return { default: { DomUtil }, DomUtil };
});
let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../utils/landMask.js', () => ({
  createLandMask: () => ({
    get: () => spies.masks.path,
    invalidate: () => { spies.masks.invalidations += 1; },
  }),
}));
vi.mock('../utils/heatField.js', async (importOriginal) => ({
  ...(await importOriginal()),
  drawTiles: (canvas, map, points, win, options) => {
    spies.log.push(['drawTiles']);
    spies.draws.push({ canvas, map, points, win, options });
  },
  radiusFor: (map, metres) => metres / 100,
  load: () => new Promise((resolve, reject) => { spies.loads.push({ resolve, reject }); }),
  land: () => spies.land,
}));

const POINTS = [{ lat: 55.6, lng: -1.7, rid: 'North East', r: [4] }];
const UNRATED = [{ lat: 54.9, lng: -2.1, rid: 'North East', r: [0] }];
const WEATHER = { lat: 54.8, lng: -2.2, rid: 'North East', reason: 'HIGH_CLOUD' };
const TIDE = { lat: 55.1, lng: -2.0, rid: 'North East', reason: 'TIDE_MISALIGNED' };
const OUTSIDE = [{ lat: 54.2, lng: -2.9, rid: 'The Lakes' }];
const ALLOWED = [{ lat: 55.6, lng: -1.7, rid: 'North East' }];
const HOME = { lat: 54.9, lon: -1.4 };
const LAND_PATH = { stub: 'land' };
/** The outline width at zoom 9: a third of the way from 1.4px to 1.6px. */
const OUTLINE_AT_9 = 1.4 + (1.6 - 1.4) * (1 / 3);

let frames;
let originalGetContext;
let originalDpr;

beforeEach(() => {
  frames = installFrameQueue();
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  originalDpr = window.devicePixelRatio;
  const context = recordingContext(spies.log);
  HTMLCanvasElement.prototype.getContext = () => context;
  spies.log.length = 0;
  spies.draws.length = 0;
  spies.loads.length = 0;
  spies.land = {};
  spies.masks.path = null;
  spies.masks.invalidations = 0;
});

afterEach(() => {
  frames.restore();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  window.devicePixelRatio = originalDpr;
  currentMap = null;
  setFakeTheme('dark');
  document.body.innerHTML = '';
});

const lastOptions = () => spies.draws.at(-1).options;

async function mount(props = {}, { zoom = 9, map = {}, strict = false } = {}) {
  currentMap = makeMap({ zoom, ...map });
  currentMap.getPixelBounds = () => ({ min: { x: 120, y: 80 } });
  const element = (more) => {
    const layer = <MapHeatLayer points={POINTS} conf={1} {...props} {...more} />;
    return strict ? <StrictMode>{layer}</StrictMode> : layer;
  };
  let view;
  await act(async () => { view = render(element({})); });
  // Cumulative, so each step changes only the input it names.
  let current = {};
  const update = (more) => {
    current = { ...current, ...more };
    return act(async () => { view.rerender(element(current)); });
  };
  return { ...view, update };
}

const flush = () => act(async () => { frames.run(); });
const fire = (...events) => act(async () => { events.forEach((event) => currentMap.fire(event)); });
const canvasIn = () => currentMap.panes['wf-heat'].querySelector('canvas');

/** What every dark, sky-rating, clipped paint carries at zoom 9 before the optional groups. */
function darkBase() {
  return {
    radius: 72,
    grid: 6,
    blur: 4,
    conf: 1,
    opacity: 0.92,
    localPeak: true,
    bloom: 1,
    bloomRGB: paletteFor('dark').bloom,
    palette: paletteFor('dark'),
    ramp: rampFor('dark').rgb,
    clipPath: null,
    clipSoft: 4,
    clipGrow: 42,
    clipDx: -120,
    clipDy: -80,
  };
}

describe('the options handed to drawTiles, whole', () => {
  it('a plain dark window carries exactly the base keys', async () => {
    await mount();
    expect(lastOptions()).toStrictEqual(darkBase());
    const { canvas, map, points, win } = spies.draws.at(-1);
    expect(canvas).toBe(canvasIn());
    expect(map).toBe(currentMap);
    expect(points).toBe(POINTS);
    expect(win).toBe(0);
  });

  it('a light page asks for the field alpha, the ink bloom and its composite', async () => {
    setFakeTheme('light');
    await mount();
    const light = paletteFor('light');
    expect(lastOptions()).toStrictEqual({
      ...darkBase(),
      palette: light,
      ramp: rampFor('light').rgb,
      opacity: light.fieldOpacity,
      alpha: light.fieldAlpha,
      bloomRGB: light.bloom,
      bloomComposite: 'multiply',
      bloomA: light.bloomA,
    });
  });

  it('a light page at street zoom fades to the palette\'s own floor', async () => {
    setFakeTheme('light');
    await mount({}, { zoom: 13 });
    const light = paletteFor('light');
    expect(lastOptions().opacity).toBeCloseTo(light.fieldOpacity * light.heatFloor, 10);
  });

  it('a window with no rating carries no bloom key at all', async () => {
    await mount({ bloomAllowed: false });
    const expected = darkBase();
    delete expected.bloom;
    delete expected.bloomRGB;
    expect(lastOptions()).toStrictEqual(expected);
  });

  it.each([[true], [false]])('an aurora night asks for its own bloom (bloomAllowed %s)', async (bloomAllowed) => {
    await mount({ ramp: AURORA_RAMP.rgb, bloom: AURORA_BLOOM, bloomAllowed });
    expect(lastOptions()).toStrictEqual({
      ...darkBase(),
      ramp: AURORA_RAMP.rgb,
      localPeak: false,
      bloom: 1,
      bloomFrom: AURORA_BLOOM.from,
      bloomA: AURORA_BLOOM.a,
      bloomRGB: AURORA_BLOOM.rgb,
      bloomPasses: AURORA_BLOOM.passes,
    });
  });

  it.each([[null], [[]]])('adds nothing for empty lists (%j)', async (empty) => {
    await mount({ unrated: empty, stood: empty, outside: null, allowed: null, homeCoords: null });
    expect(lastOptions()).toStrictEqual(darkBase());
  });

  it('adds the unrated hatch alone', async () => {
    await mount({ unrated: UNRATED });
    expect(lastOptions()).toStrictEqual({ ...darkBase(), unrated: UNRATED });
  });

  it('adds the stand-down hatch, its radius and the weather-only field', async () => {
    const stood = [WEATHER, TIDE];
    await mount({ stood });
    expect(lastOptions()).toStrictEqual({
      ...darkBase(), stood, standRadius: 65, stoodField: [WEATHER],
    });
  });

  it('keeps an empty stoodField key when every stand-down is the tide\'s', async () => {
    const stood = [TIDE];
    await mount({ stood });
    expect(lastOptions()).toStrictEqual({
      ...darkBase(), stood, standRadius: 65, stoodField: [],
    });
  });

  it('adds the outside veil and outline on a clipped paint with the land in hand', async () => {
    spies.masks.path = LAND_PATH;
    await mount({ outside: OUTSIDE, allowed: ALLOWED, unrated: UNRATED, stood: [WEATHER], dim: ASK_HEAT_DIM });
    expect(lastOptions()).toStrictEqual({
      ...darkBase(),
      clipPath: LAND_PATH,
      opacity: 0.92 * ASK_HEAT_DIM,
      unrated: UNRATED,
      stood: [WEATHER],
      standRadius: 65,
      stoodField: [WEATHER],
      outside: OUTSIDE,
      allowed: ALLOWED,
      outlineWidth: OUTLINE_AT_9,
    });
  });

  it('keeps an empty outside array and gives an empty allowed for a missing one', async () => {
    spies.masks.path = LAND_PATH;
    await mount({ outside: [], allowed: null });
    expect(lastOptions()).toStrictEqual({
      ...darkBase(), clipPath: LAND_PATH, outside: [], allowed: [], outlineWidth: OUTLINE_AT_9,
    });
  });

  it('adds no outside keys while the land is still in flight', async () => {
    await mount({ outside: OUTSIDE, allowed: ALLOWED });
    expect(lastOptions()).toStrictEqual(darkBase());
  });

  it('at and above the clip zoom carries no clip or outside key', async () => {
    spies.masks.path = LAND_PATH;
    await mount({ outside: OUTSIDE, allowed: ALLOWED }, { zoom: 11.5 });
    const expected = darkBase();
    ['clipPath', 'clipSoft', 'clipGrow', 'clipDx', 'clipDy'].forEach((key) => delete expected[key]);
    expected.opacity = lastOptions().opacity;
    expect(lastOptions()).toStrictEqual(expected);
    expect(expected.opacity).toBeCloseTo(0.92 * (1 - 0.65 * (1.1 / 1.6)), 10);
  });

  it('passes a missing conf through as null', async () => {
    await mount({ conf: null });
    expect(lastOptions()).toStrictEqual({ ...darkBase(), conf: null });
  });
});

describe('how many paints each event costs', () => {
  const painted = async (action) => {
    const before = spies.draws.length;
    await action();
    await flush();
    return spies.draws.length - before;
  };

  it('paints once on mount with the land already there, and reads it once', async () => {
    await mount();
    await act(async () => { spies.loads[0].resolve({}); });
    expect(spies.draws).toHaveLength(1);
    expect(spies.masks.invalidations).toBe(0);
  });

  it('a pan costs one paint, at the end', async () => {
    await mount();
    await fire('move', 'move', 'move');
    expect(spies.draws).toHaveLength(1);
    expect(await painted(async () => {
      currentMap.centre = { lat: 56, lng: -2 };
      await fire('moveend');
    })).toBe(1);
  });

  it('a zoom, a pinch and a fly-to each cost one paint, at the end', async () => {
    await mount();
    for (const zoom of [10, 8.5, 12]) {
      const before = spies.draws.length;
      currentMap.zoom = zoom - 0.25;
      await fire('zoom', 'move');
      currentMap.zoom = zoom;
      await fire('zoom', 'move');
      await flush();
      expect(spies.draws.length).toBe(before);
      await fire('zoomend', 'moveend');
      await flush();
      expect(spies.draws.length).toBe(before + 1);
    }
  });

  it('a map resize or view reset costs one paint and drops the mask', async () => {
    await mount();
    expect(await painted(() => fire('resize'))).toBe(1);
    expect(spies.masks.invalidations).toBe(1);
    expect(await painted(() => fire('viewreset'))).toBe(1);
    expect(spies.masks.invalidations).toBe(1);
  });

  it('a window step, a rating arriving and a theme change each cost one paint', async () => {
    const view = await mount();
    expect(await painted(() => view.update({ points: [{ ...POINTS[0], r: [2] }] }))).toBe(1);
    expect(await painted(() => view.update({ unrated: UNRATED }))).toBe(1);
    expect(await painted(() => view.update({ conf: 0.5 }))).toBe(1);
    expect(await painted(() => view.update({ stood: [WEATHER] }))).toBe(1);
    expect(await painted(() => view.update({ outside: OUTSIDE }))).toBe(1);
    expect(await painted(() => view.update({ allowed: ALLOWED }))).toBe(1);
    expect(await painted(() => view.update({ homeCoords: HOME }))).toBe(1);
    expect(await painted(() => view.update({ rings: true }))).toBe(1);
    expect(await painted(() => view.update({ dim: ASK_HEAT_DIM }))).toBe(1);
    expect(await painted(() => view.update({ bloomAllowed: false }))).toBe(1);
    expect(await painted(() => act(async () => { setFakeTheme('light'); }))).toBe(1);
    expect(await painted(() => act(async () => { setFakeTheme('dark'); }))).toBe(1);
  });

  it('a render that changes nothing costs none', async () => {
    const view = await mount({ homeCoords: HOME, rings: true, stood: null });
    expect(await painted(() => view.update({}))).toBe(0);
  });

  it('a gesture cut short by new inputs repaints and clears the transform first', async () => {
    const view = await mount();
    currentMap.zoom = 10;
    await fire('zoom');
    expect(canvasIn().style.transform).toBe('scale(2)');
    await view.update({ points: [] });
    expect(spies.log.filter(([name]) => name === 'setPosition').at(-1)[2]).toBe('');
    currentMap.zoom = 9;
    await fire('zoom', 'move');
    expect(await painted(() => fire('zoomend', 'moveend'))).toBe(1);
  });
});

describe('the canvas calls, in order', () => {
  it('positions, draws, then the coast, then the rings', async () => {
    spies.masks.path = LAND_PATH;
    await mount({ homeCoords: HOME, rings: true });
    const home = currentMap.latLngToContainerPoint([HOME.lat, HOME.lon]);
    currentMap.latLngToContainerPoint = ([lat, lng]) => ({ x: (lng + 3) * 10, y: (56 - lat) * 111.2 });
    spies.log.length = 0;
    await fire('resize');
    await flush();
    const at = currentMap.latLngToContainerPoint([HOME.lat, HOME.lon]);
    const palette = paletteFor('dark');
    expect(home).not.toStrictEqual(at);
    expect(spies.log).toStrictEqual([
      ['setPosition', { x: -40, y: -25 }, ''],
      ['drawTiles'],
      ['setTransform', 1, 0, 0, 1, 0, 0],
      ['save'],
      ['translate', -120, -80],
      ['strokeStyle', palette.mapCoastStroke(0.5)],
      ['lineWidth', 0.8],
      ['stroke', LAND_PATH],
      ['restore'],
      ['setTransform', 1, 0, 0, 1, 0, 0],
      ['save'],
      ['setLineDash', [3, 4]],
      ['lineWidth', 1],
      ['strokeStyle', palette.mapRingStroke],
      ['beginPath'],
      ['arc', at.x, at.y, 25 * 1.609344, 0, Math.PI * 2],
      ['stroke'],
      ['beginPath'],
      ['arc', at.x, at.y, 50 * 1.609344, 0, Math.PI * 2],
      ['stroke'],
      ['restore'],
    ]);
  });

  // The frame is 800×500 and the ceiling is 1.15× its LARGER side (920px): at 10px/km the 50-mile ring (805px) is
  // inside it though wider than 1.15× the smaller side, and at 12px/km (966px) it is not.
  it.each([[10, 2], [12, 1]])('at %s px/km draws %s rings on a frame that is not square', async (pxPerKm, rings) => {
    await mount({ homeCoords: HOME, rings: true });
    currentMap.latLngToContainerPoint = ([lat, lng]) => ({ x: (lng + 3) * 10, y: (56 - lat) * 111.2 * pxPerKm });
    spies.log.length = 0;
    await fire('resize');
    await flush();
    expect(spies.log.filter(([name]) => name === 'arc')).toHaveLength(rings);
  });

  it.each([[1, 800], [2, 1600], [3, 1600]])('backs the canvas at device pixel ratio %s', async (ratio, width) => {
    window.devicePixelRatio = ratio;
    spies.masks.path = LAND_PATH;
    await mount();
    const canvas = canvasIn();
    expect(canvas.width).toBe(width);
    expect(canvas.style.width).toBe('800px');
    expect(spies.log).toContainEqual(['setTransform', width / 800, 0, 0, width / 800, 0, 0]);
    expect(spies.log).toContainEqual(['translate', -120, -80]);
  });
});

describe('the land upgrade', () => {
  it('repaints once when the land arrives late', async () => {
    spies.land = null;
    await mount();
    expect(spies.draws).toHaveLength(1);
    spies.masks.path = LAND_PATH;
    await act(async () => { spies.loads[0].resolve({}); });
    expect(spies.draws).toHaveLength(2);
    expect(spies.masks.invalidations).toBe(1);
    expect(lastOptions().clipPath).toBe(LAND_PATH);
  });

  it('stays unclipped, without repainting, when the land fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    spies.land = null;
    await mount();
    const failure = new Error('no chunk');
    await act(async () => { spies.loads[0].reject(failure); });
    expect(error).toHaveBeenCalledWith('[MapHeatLayer] land geometry failed to load; the field stays unclipped', failure);
    expect(spies.draws).toHaveLength(1);
    error.mockRestore();
  });

  it('does nothing when the land arrives after unmount', async () => {
    spies.land = null;
    const view = await mount();
    view.unmount();
    spies.log.length = 0;
    await act(async () => { spies.loads[0].resolve({}); });
    expect(spies.log).toStrictEqual([]);
    expect(spies.masks.invalidations).toBe(0);
  });
});

describe('hosts that cannot paint', () => {
  it.each([
    ['a zero-sized map', { size: { x: 0, y: 0 } }],
    ['a hidden map', { onScreen: false }],
  ])('draws nothing into %s', async (label, map) => {
    await mount({}, { map });
    expect(spies.draws).toHaveLength(0);
  });

  it('draws nothing, and does not throw, without a map size', async () => {
    currentMap = makeMap();
    currentMap.getSize = undefined;
    await act(async () => { render(<MapHeatLayer points={POINTS} conf={1} />); });
    expect(spies.draws).toHaveLength(0);
  });

  it('renders nothing without a pane', async () => {
    currentMap = makeMap();
    currentMap.createPane = undefined;
    let view;
    await act(async () => { view = render(<MapHeatLayer points={POINTS} conf={1} />); });
    expect(view.container).toBeEmptyDOMElement();
    expect(spies.draws).toHaveLength(0);
  });

  it('renders without ResizeObserver or matchMedia', async () => {
    const observer = global.ResizeObserver;
    const media = global.matchMedia;
    delete global.ResizeObserver;
    delete global.matchMedia;
    try {
      await mount();
      expect(spies.draws).toHaveLength(1);
    } finally {
      global.ResizeObserver = observer;
      global.matchMedia = media;
    }
  });
});

describe('StrictMode and unmount', () => {
  it('keeps one pane, one canvas and one subscription per event under StrictMode', async () => {
    await mount({}, { strict: true });
    expect(currentMap.panes['wf-heat'].querySelectorAll('canvas')).toHaveLength(1);
    const counts = Object.fromEntries([...currentMap.handlers].map(([name, list]) => [name, list.length]));
    expect(counts).toStrictEqual({
      move: 1, zoom: 1, viewreset: 1, resize: 2, moveend: 1, zoomend: 2,
    });
    const before = spies.draws.length;
    await fire('resize');
    await flush();
    expect(spies.draws.length).toBe(before + 1);
  });

  it('leaves no listener, observer, frame or canvas behind, and keeps the pane', async () => {
    const disconnect = vi.spyOn(global.ResizeObserver.prototype, 'disconnect');
    const removed = vi.spyOn(window, 'removeEventListener');
    const view = await mount();
    await fire('resize');
    expect(frames.pending()).toBe(1);
    view.unmount();
    expect(frames.pending()).toBe(0);
    expect([...currentMap.handlers.values()].flat()).toHaveLength(0);
    expect(disconnect).toHaveBeenCalled();
    expect(removed).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(currentMap.panes['wf-heat']).toBeDefined();
    expect(currentMap.panes['wf-heat'].querySelector('canvas')).toBeNull();
    disconnect.mockRestore();
    removed.mockRestore();
  });
});
