import { describe, it, expect } from 'vitest';
import { applyHardClip, applySoftMask, bucketPoints, centroid, fit, forNeighbours, land, load, proj } from '../utils/heatFieldKernel.js';
import { installCanvasStub } from './heatFieldCanvasStub.js';
import { field, paint } from './heatHost.js';

/**
 * The kernel module, tested directly (code-quality plan, Phase 3): the bucket index, the per-cell
 * writers behind {@code field}, the two clip helpers and the host plumbing. `heatField.test.js`
 * pins the same behaviour through the public barrel; these pin each module-level function on its
 * own so a regression names the function that broke.
 */

const stub = installCanvasStub((c) => ({
  filter: c.filter, alpha: c.globalAlpha, op: c.globalCompositeOperation, line: c.lineWidth,
}));

const names = (ctx) => ctx.calls.map((c) => c.name);

describe('bucketPoints', () => {
  it('drops points beyond the frame plus the kernel reach and buckets the rest', () => {
    const near = { x: 10, y: 10, sc: 3, rid: 'A' };
    const far = { x: 5000, y: 10, sc: 3, rid: 'A' };

    const grid = bucketPoints([near, far], 100, 100, 20, 4);

    expect(grid.keep).toEqual([near]);
    expect(grid.B).toBeCloseTo(49, 6);
    expect(grid.buckets.filter(Boolean).flat()).toEqual([near]);
  });

  it('keeps a point exactly on the cull margin and drops one a hair beyond it', () => {
    const margin = 2.45 * 20 + 4;
    const on = { x: -margin, y: 0 };
    const off = { x: -margin - 0.01, y: 0 };

    expect(bucketPoints([on, off], 100, 100, 20, 4).keep).toEqual([on]);
  });

  it('never makes a bucket narrower than one pixel', () => {
    expect(bucketPoints([], 10, 10, 0, 4).B).toBe(1);
  });
});

describe('forNeighbours', () => {
  it('visits the buckets of the 3x3 neighbourhood and nothing further', () => {
    const grid = bucketPoints([
      { x: 50, y: 50, id: 'here' }, { x: 50 + 49, y: 50, id: 'beside' }, { x: 50 + 3 * 49, y: 50, id: 'far' },
    ], 400, 400, 20, 4);
    const seen = [];

    forNeighbours(grid, 50, 50, (list) => seen.push(...list.map((p) => p.id)));

    expect(seen.sort()).toEqual(['beside', 'here']);
  });

  it('is silent for a cell whose whole neighbourhood is empty', () => {
    const grid = bucketPoints([{ x: 10, y: 10 }], 400, 400, 20, 4);
    const seen = [];

    forNeighbours(grid, 390, 390, (list) => seen.push(list));

    expect(seen).toEqual([]);
  });
});

describe('field', () => {
  const ONE = [{ x: 40, y: 40, sc: 4, rid: 'A' }];
  const ramp = () => [30, 60, 90];
  const cellAt = (f, x, y) => ((y / f.gp) * f.cols + x / f.gp) * 4;

  it('is null when no point can reach the frame', () => {
    expect(field([{ x: 9999, y: 9999, sc: 3, rid: 'A' }], 100, 100, {})).toBeNull();
  });

  it('writes the ramp colour and a coverage-clamped alpha at a covered cell', () => {
    const f = field(ONE, 100, 100, { radius: 30, grid: 4, ramp });
    const k = cellAt(f, 40, 40);

    expect(Array.from(f.img.data.slice(k, k + 3))).toEqual([30, 60, 90]);
    expect(f.img.data[k + 3]).toBe(Math.round((1 - Math.exp(-1 / 1.15)) * 206));
    expect(f.bloom).toBeNull();
    expect(f.bloomImg).toBeNull();
  });

  it('leaves uncovered ground transparent', () => {
    const f = field(ONE, 400, 400, { radius: 14, grid: 4, ramp });

    expect(f.img.data[cellAt(f, 396, 396) + 3]).toBe(0);
  });

  it('thins and desaturates by the uncertainty: 0.6 of it toward the grey mean', () => {
    const f = field(ONE, 100, 100, { radius: 30, grid: 4, ramp, conf: 0.5 });
    const k = cellAt(f, 40, 40);

    expect(f.unc).toBe(0.5);
    expect(Array.from(f.img.data.slice(k, k + 3))).toEqual([39, 60, 81]);
    expect(f.img.data[k + 3]).toBe(Math.round((1 - Math.exp(-1 / 1.15)) * 206 * (1 - 0.34 * 0.5)));
  });

  it('applies opts.desat after the uncertainty step, toward the new mean', () => {
    const f = field(ONE, 100, 100, { radius: 30, grid: 4, ramp, desat: 1 });
    const k = cellAt(f, 40, 40);

    expect(Array.from(f.img.data.slice(k, k + 3))).toEqual([60, 60, 60]);
  });

  it('clamps an out-of-range confidence and treats an absent one as 1', () => {
    expect(field(ONE, 100, 100, { radius: 30, conf: 7 }).unc).toBe(0);
    expect(field(ONE, 100, 100, { radius: 30, conf: -3 }).unc).toBe(1);
    expect(field(ONE, 100, 100, { radius: 30 }).unc).toBe(0);
  });

  it('takes the alpha ceiling from opts.alpha, honouring an explicit zero', () => {
    const f = field(ONE, 100, 100, { radius: 30, grid: 4, ramp, alpha: 0 });

    expect(f.img.data[cellAt(f, 40, 40) + 3]).toBe(0);
  });

  it('fades every other region almost to nothing when focused', () => {
    const pts = [{ x: 40, y: 40, sc: 4, rid: 'A' }, { x: 300, y: 300, sc: 4, rid: 'B' }];
    const f = field(pts, 400, 400, { radius: 30, grid: 4, ramp, focus: 'A' });

    expect(f.img.data[cellAt(f, 40, 40) + 3]).toBeGreaterThan(100);
    expect(f.img.data[cellAt(f, 300, 300) + 3]).toBeLessThan(2);
  });

  it('builds the bloom layer only on request, in the ember colour, gated at 3 stars by default', () => {
    const hot = field([{ x: 40, y: 40, sc: 5, rid: 'A' }], 100, 100, { radius: 30, grid: 4, ramp, bloom: true });
    const cool = field([{ x: 40, y: 40, sc: 2.5, rid: 'A' }], 100, 100, { radius: 30, grid: 4, ramp, bloom: true });
    const k = cellAt(hot, 40, 40);

    expect(hot.bloom).not.toBeNull();
    expect(Array.from(hot.bloomImg.data.slice(k, k + 3))).toEqual([255, 138, 66]);
    expect(hot.bloomImg.data[k + 3]).toBe(Math.round(1 * (1 - Math.exp(-1 / 1.15)) * 190));
    expect(cool.bloomImg.data[k + 3]).toBe(0);
  });

  it('honours bloomFrom, bloomA and bloomRGB, and scales the bloom by confidence', () => {
    const f = field([{ x: 40, y: 40, sc: 4, rid: 'A' }], 100, 100, {
      radius: 30, grid: 4, ramp, bloom: true, bloomFrom: 2, bloomA: 100, bloomRGB: [1, 2, 3], conf: 0.5,
    });
    const k = cellAt(f, 40, 40);
    const t = Math.pow((4 - 2) / (5 - 2), 1.2);

    expect(Array.from(f.bloomImg.data.slice(k, k + 3))).toEqual([1, 2, 3]);
    expect(f.bloomImg.data[k + 3]).toBe(Math.round(t * (1 - Math.exp(-1 / 1.15)) * 100 * 0.5));
  });

  it('draws the field and the bloom onto their own canvases', () => {
    const f = field(ONE, 100, 100, { radius: 30, bloom: true });

    expect(stub.contexts.get(f.canvas).calls.map((c) => c.name)).toEqual(['putImageData']);
    expect(stub.contexts.get(f.bloom).calls.map((c) => c.name)).toEqual(['putImageData']);
    expect(f.canvas.width).toBe(f.cols);
    expect(f.bloom.height).toBe(f.rows);
  });
});

describe('applyHardClip', () => {
  it('slides the clip path by clipDx/clipDy, clips, and slides back', () => {
    const ctx = document.createElement('canvas').getContext('2d');
    const path = { id: 'p' };

    applyHardClip(ctx, { clipPath: path, clipDx: 3, clipDy: -2 });

    expect(ctx.calls.map((c) => [c.name, c.args])).toEqual([
      ['translate', [3, -2]], ['clip', [path]], ['translate', [-3, 2]],
    ]);
  });

  it('lays the clip callback into the context when there is no clipPath', () => {
    const ctx = document.createElement('canvas').getContext('2d');
    let handed = null;

    applyHardClip(ctx, { clip: (c) => { handed = c; } });

    expect(handed).toBe(ctx);
    expect(names(ctx)).toEqual(['beginPath', 'clip']);
  });

  it('does nothing without either', () => {
    const ctx = document.createElement('canvas').getContext('2d');

    applyHardClip(ctx, {});

    expect(ctx.calls).toEqual([]);
  });
});

describe('applySoftMask', () => {
  function temp() {
    const cv = document.createElement('canvas');
    cv.width = 200;
    cv.height = 100;
    return cv.getContext('2d');
  }

  it('masks the temp surface with one destination-in draw of a blurred fill', () => {
    const tc = temp();
    const path = { id: 'p' };

    applySoftMask(tc, 100, 50, 2, { clipPath: path, clipSoft: 4, clipDx: 1, clipDy: 2 });

    const mc = stub.allContexts[stub.allContexts.length - 1];
    expect(mc.filter).toBe('blur(4px)');
    expect(mc.calls.map((c) => c.name)).toEqual(['setTransform', 'translate', 'fill']);
    expect(mc.calls[1].args).toEqual([1, 2]);
    expect(mc.calls[2].args).toEqual([path]);
    expect(tc.globalCompositeOperation).toBe('destination-in');
    expect(names(tc)).toEqual(['setTransform', 'drawImage']);
  });

  it('dilates the mask by stroking the same path when clipGrow is set', () => {
    const tc = temp();

    applySoftMask(tc, 100, 50, 2, { clipPath: {}, clipSoft: 4, clipGrow: 5 });

    const mc = stub.allContexts[stub.allContexts.length - 1];
    expect(mc.calls.map((c) => c.name)).toEqual(['setTransform', 'translate', 'stroke', 'fill']);
    expect(mc.lineWidth).toBe(10);
    expect(mc.lineJoin).toBe('round');
  });
});

describe('paint', () => {
  const PTS = [{ x: 40, y: 40, sc: 4, rid: 'A' }];

  it('returns null and draws nothing when the field is empty', () => {
    const ctx = document.createElement('canvas').getContext('2d');

    expect(paint(ctx, 100, 100, [], {})).toBeNull();
    expect(ctx.calls).toEqual([]);
  });

  it('draws field then bloom inside one save/restore, blurred by the uncertainty', () => {
    const ctx = document.createElement('canvas').getContext('2d');

    const f = paint(ctx, 100, 100, PTS, { radius: 30, bloom: true, conf: 0.5 });

    expect(names(ctx)).toEqual(['save', 'drawImage', 'drawImage', 'restore']);
    expect(ctx.calls[1].filter).toBe(`blur(${3 + 0.5 * 2.6}px)`);
    expect(ctx.calls[2].filter).toBe(`blur(${3 * 2.4 + 0.5 * 3}px)`);
    expect(ctx.calls[2].op).toBe('lighter');
    expect(f.n).toBe(1);
  });

  it('takes the soft route through a temp surface when clipPath and clipSoft are both set', () => {
    const cv = document.createElement('canvas');
    cv.width = 100;
    cv.height = 100;
    const ctx = cv.getContext('2d');

    paint(ctx, 100, 100, PTS, { radius: 30, clipPath: {}, clipSoft: 2 });

    expect(names(ctx)).toEqual(['save', 'drawImage', 'restore']);
    expect(ctx.calls[1].alpha).toBe(1);
    expect(ctx.calls[1].filter).toBe('none');
  });
});

describe('fit', () => {
  it('sizes the backing store for the pixel ratio, capped at 2, and scales the context', () => {
    const real = window.devicePixelRatio;
    window.devicePixelRatio = 3;
    try {
      const cv = document.createElement('canvas');

      const ctx = fit(cv, 100, 50);

      expect([cv.width, cv.height]).toEqual([200, 100]);
      expect(cv.style.width).toBe('100px');
      expect(ctx.calls[0].args).toEqual([2, 0, 0, 2, 0, 0]);
    } finally {
      window.devicePixelRatio = real;
    }
  });

  it('does not reassign an unchanged backing store, which would zero it', () => {
    const cv = document.createElement('canvas');
    let writes = 0;
    let w = 0;
    let h = 0;
    Object.defineProperty(cv, 'width', { get: () => w, set: (v) => { writes += 1; w = v; } });
    Object.defineProperty(cv, 'height', { get: () => h, set: (v) => { writes += 1; h = v; } });

    fit(cv, 100, 50);
    fit(cv, 100, 50);

    expect(writes).toBe(2);
  });
});

describe('load / land', () => {
  it('shares one promise and one object, and exposes the geometry through land()', async () => {
    const a = load();
    const b = load();

    expect(a).toBe(b);
    const geo = await a;
    expect(land()).toBe(geo);
    expect(await load()).toBe(geo);
    expect(geo.type).toBe('FeatureCollection');
  });
});

describe('proj / centroid', () => {
  it('fits a Mercator projection with a 2px bleed', () => {
    const p = proj(200, 100);

    expect(Number.isFinite(p([-2, 54])[0])).toBe(true);
  });

  it('projects the centroid of one region only, or null for an unknown one', () => {
    const spots = [{ rid: 'A', x: 0 }, { rid: 'A', x: 10 }, { rid: 'B', x: 100 }];
    const project = (s) => [s.x, s.x * 2];

    expect(centroid(spots, 'A', project)).toEqual([5, 10]);
    expect(centroid(spots, 'Z', project)).toBeNull();
  });
});
