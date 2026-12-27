import { describe, it, expect, beforeAll, vi } from 'vitest';
import { radiusFor, REACH_DESAT, REACH_FADE } from '../utils/heatFieldDraw.js';
import { load } from '../utils/heatFieldKernel.js';
import { installCanvasStub, PATH_METHODS } from './heatFieldCanvasStub.js';
import { drawGeoOn, drawTiles } from './heatHost.js';

/**
 * The drawing hosts, tested directly (code-quality plan, Phase 3). `heatField.test.js`,
 * `heatFieldReach.test.js` and the unknown/stand-down/outside suites pin the same drawing through
 * the barrel; this suite pins {@code drawGeoOn}'s steps, {@code drawTiles} and {@code radiusFor}
 * on their own. The land geometry is a module-level latch, so the "declines before it loads" case
 * takes a fresh module graph, whose latch no other test has filled.
 */

const stub = installCanvasStub((c) => ({
  fill: c.fillStyle, stroke: c.strokeStyle, line: c.lineWidth, dash: c.dash, alpha: c.globalAlpha,
}));

const SPOTS = [
  { lat: 54.5, lng: -2.5, r: [4, 1], rid: 'A' },
  { lat: 52.5, lng: -1.5, r: [2, 5], rid: 'B' },
];
const FIT = {
  type: 'MultiPoint',
  coordinates: [[-6, 50], [2, 50], [2, 59], [-6, 59]],
};

const host = (cv, over = {}) => ({
  cv, w: 200, h: 140, spots: SPOTS, win: 0, ...over,
});
const names = (ctx) => ctx.calls.map((c) => c.name).filter((n) => !PATH_METHODS.includes(n));
const count = (ctx, name) => ctx.calls.filter((c) => c.name === name).length;

describe('drawGeoOn before the land geometry has loaded', () => {
  it('declines, drawing nothing', async () => {
    vi.resetModules();
    const { drawGeoOn: cold } = await import('./heatHost.js');
    const cv = document.createElement('canvas');

    expect(cold(host(cv), { fit: FIT })).toBeNull();
    expect(stub.allContexts).toEqual([]);
  });
});

describe('drawGeoOn', () => {
  beforeAll(async () => { await load(); });

  const run = (over, opts) => {
    const cv = document.createElement('canvas');
    const projection = drawGeoOn(host(cv, over), { fit: FIT, ...opts });
    return { cv, ctx: stub.contexts.get(cv), projection };
  };

  it.each([
    ['no canvas', { cv: null }],
    ['a box 20px or smaller wide', { w: 20 }],
    ['a box 20px or smaller high', { h: 20 }],
  ])('declines for %s', (label, over) => {
    expect(drawGeoOn(host(document.createElement('canvas'), over), { fit: FIT })).toBeNull();
  });

  it('fills the sea, then the plate, strokes the coast last and returns the projection', () => {
    const { ctx, projection } = run();

    expect(typeof projection).toBe('function');
    const fills = ctx.calls.filter((c) => c.name === 'fillRect' || c.name === 'fill');
    expect(fills.map((c) => [c.name, c.fill])).toEqual([['fillRect', '#0B1016'], ['fill', '#1C2631']]);
    expect(ctx.calls.find((c) => c.name === 'fillRect').args).toEqual([0, 0, 200, 140]);
    const last = ctx.calls[ctx.calls.length - 1];
    expect(last).toMatchObject({ name: 'stroke', stroke: '#3A4A5C', line: 0.7 });
  });

  it('takes the sea, plate, stroke and line from the options', () => {
    const { ctx } = run({}, {
      sea: 'blue', plate: 'green', stroke: 'red', line: 2,
    });

    expect(ctx.calls.find((c) => c.name === 'fillRect').fill).toBe('blue');
    expect(ctx.calls.find((c) => c.name === 'fill').fill).toBe('green');
    expect(ctx.calls[ctx.calls.length - 1]).toMatchObject({ stroke: 'red', line: 2 });
  });

  it('paints the field between the plate and the coastline, scored at the window', () => {
    const { ctx } = run({ win: 1 }, { radius: 30 });

    expect(count(ctx, 'drawImage')).toBe(1);
    expect(names(ctx).indexOf('drawImage')).toBeGreaterThan(names(ctx).indexOf('fill'));
    expect(names(ctx).indexOf('drawImage')).toBeLessThan(names(ctx).lastIndexOf('stroke'));
  });

  it('rules the no-data hatch over the plate, under the coastline, only when asked', () => {
    const plain = run();
    const hatched = run({}, { hatch: true });

    expect(count(plain.ctx, 'stroke')).toBe(1);
    expect(count(hatched.ctx, 'stroke')).toBe(2);
  });

  it('hatches the unrated ground, then the stood-down ground, before the field', () => {
    const { ctx } = run({}, {
      radius: 30, unrated: [SPOTS[0]], stood: [SPOTS[1]],
    });

    const draws = ctx.calls.filter((c) => c.name === 'drawImage');
    expect(draws).toHaveLength(3);
    expect(count(ctx, 'clip')).toBe(3);
  });

  it('draws nothing extra for empty unrated and stood lists', () => {
    const base = run({}, { radius: 30 });
    const empty = run({}, { radius: 30, unrated: [], stood: [] });

    expect(names(empty.ctx)).toEqual(names(base.ctx));
  });

  it('adds the beyond layer\'s faded field and hatches, all under the within field', () => {
    const base = run({}, { radius: 30 });
    const beyond = run({}, {
      radius: 30,
      beyond: {
        points: [{ lat: 51.5, lng: -3, r: [3, 3], rid: 'C' }],
        unrated: [{ lat: 51.2, lng: -3, rid: 'C' }],
        stood: [{ lat: 51.8, lng: -3, rid: 'C' }],
        stoodField: [{ lat: 51.9, lng: -3, rid: 'C' }],
      },
    });

    expect(count(base.ctx, 'drawImage')).toBe(1);
    expect(count(beyond.ctx, 'drawImage')).toBe(4);
  });

  it('draws a beyond layer with no hatches of its own as just the faded field', () => {
    const { ctx } = run({}, {
      radius: 30, beyond: { points: [{ lat: 51.5, lng: -3, r: [3, 3], rid: 'C' }] },
    });

    expect(count(ctx, 'drawImage')).toBe(2);
  });

  it('tolerates a beyond layer with no points at all', () => {
    const withEmpty = run({}, { radius: 30, beyond: {} });
    const without = run({}, { radius: 30 });

    expect(withEmpty.projection).not.toBeNull();
    expect(names(withEmpty.ctx)).toEqual(names(without.ctx));
  });

  it('veils the outside places first and strokes the dashed outline after the field', () => {
    const { ctx } = run({}, {
      radius: 30, outside: [SPOTS[1]], allowed: [SPOTS[0]],
    });

    const dashed = ctx.calls.find((c) => c.dash);
    expect(dashed.dash).toEqual([5, 3]);
    expect(count(ctx, 'drawImage')).toBe(2);
  });

  it('exports the reach constants', () => {
    expect(REACH_FADE).toBe(0.3);
    expect(REACH_DESAT).toBe(0.5);
  });
});

describe('drawTiles', () => {
  const map = (w = 300, h = 200) => ({
    getSize: () => ({ x: w, y: h }),
    latLngToContainerPoint: ([lat, lng]) => ({ x: (lng + 6) * 30, y: (58 - lat) * 22 }),
  });

  it('declines a map 20px or smaller in either dimension', () => {
    expect(drawTiles(document.createElement('canvas'), map(20, 200), SPOTS, 0)).toBeNull();
    expect(drawTiles(document.createElement('canvas'), map(300, 20), SPOTS, 0)).toBeNull();
  });

  it('clears the canvas, paints the field and returns it', () => {
    const cv = document.createElement('canvas');

    const f = drawTiles(cv, map(), SPOTS, 0, { radius: 40, grid: 6 });

    expect(f.n).toBe(2);
    expect(names(stub.contexts.get(cv))).toEqual(['setTransform', 'clearRect', 'save', 'drawImage', 'restore']);
  });

  it('scores by the host\'s callback in place of the window index', () => {
    // One spot whose own window score (1) differs from the callback's (5); the ramp encodes the
    // score in the red channel, so the pixel at the spot's own cell says which one was used.
    const spot = { lat: 54, lng: -2, r: [1], rid: 'A' };
    const ramp = (sc) => [sc * 10, 0, 0];
    const redAtSpot = (opts) => {
      const f = drawTiles(document.createElement('canvas'), map(), [spot], 0, {
        radius: 40, grid: 8, ramp, ...opts,
      });
      return f.img.data[((88 / 8) * f.cols + 120 / 8) * 4];
    };

    expect(redAtSpot({ score: () => 5 })).toBe(50);
    expect(redAtSpot({})).toBe(10);
  });

  it('hatches the unrated and stood-down ground under the field', () => {
    const cv = document.createElement('canvas');

    drawTiles(cv, map(), SPOTS, 0, {
      radius: 40, grid: 6, unrated: [SPOTS[0]], stood: [SPOTS[1]],
    });

    expect(count(stub.contexts.get(cv), 'drawImage')).toBe(3);
  });

  it('draws nothing extra for empty or absent stood and unrated lists', () => {
    const cv = document.createElement('canvas');

    drawTiles(cv, map(), SPOTS, 0, {
      radius: 40, grid: 6, unrated: [], stood: [],
    });

    expect(count(stub.contexts.get(cv), 'drawImage')).toBe(1);
  });

  it('veils outside places and strokes the outline last', () => {
    const cv = document.createElement('canvas');

    drawTiles(cv, map(), SPOTS, 0, {
      radius: 40, outside: [SPOTS[1]], allowed: [SPOTS[0]],
    });

    const ctx = stub.contexts.get(cv);
    expect(ctx.calls.find((c) => c.dash).dash).toEqual([5, 3]);
    expect(ctx.calls[ctx.calls.length - 2].name).toBe('stroke');
  });
});

describe('radiusFor', () => {
  const at = (lat, zoom) => ({ getCenter: () => ({ lat }), getZoom: () => zoom });

  it('converts metres to pixels at the map centre', () => {
    const mpp = (156543.03392 * Math.cos((54 * Math.PI) / 180)) / 2 ** 10;

    expect(radiusFor(at(54, 10), 10000)).toBeCloseTo(10000 / mpp, 6);
  });

  it('clamps to 34..240 by default and to the caller\'s bounds when given', () => {
    expect(radiusFor(at(0, 0), 1000)).toBe(34);
    expect(radiusFor(at(0, 15), 1e6)).toBe(240);
    expect(radiusFor(at(0, 10), 10000, 100, 200)).toBe(100);
    expect(radiusFor(at(0, 10), 10000, 0, 50)).toBe(50);
  });
});
