import { describe, it, expect } from 'vitest';
import { maskPoints, paintMask, ratedMaskPoints, unknownMask, withStoodField } from '../utils/heatFieldMasks.js';
import { STOOD_FIELD_SCORE } from '../utils/heatSpots.js';
import { installCanvasStub, PATH_METHODS } from './heatFieldCanvasStub.js';
import { hatchPlate, paintStandDownLayer, paintUnknownLayer } from './heatHost.js';

/**
 * The masks module, tested directly (code-quality plan, Phase 3). The hatch texture, the unknown
 * mask and the shared mask painter are pinned through the barrel by `heatFieldUnknown.test.js` and
 * `heatFieldStandDown.test.js`; this suite pins each function of the module on its own.
 */

const stub = installCanvasStub((c) => ({
  fill: c.fillStyle, stroke: c.strokeStyle, line: c.lineWidth, alpha: c.globalAlpha, filter: c.filter,
  op: c.globalCompositeOperation,
}));

const names = (ctx) => ctx.calls.map((c) => c.name).filter((n) => !PATH_METHODS.includes(n));
const count = (ctx, name) => ctx.calls.filter((c) => c.name === name).length;
const target = () => {
  const cv = document.createElement('canvas');
  cv.width = 200;
  cv.height = 100;
  return { ctx: cv.getContext('2d'), w: 100, h: 50 };
};

describe('hatchPlate', () => {
  it('clips to the caller path with no arguments, rules the hatch and restores', () => {
    const { ctx } = target();
    const args = [];

    hatchPlate(ctx, 10, 10, (...a) => args.push(a), {});

    expect(args).toEqual([[]]);
    expect(names(ctx)).toEqual(['save', 'beginPath', 'clip', 'beginPath', 'stroke', 'restore']);
  });

  it('rules one 45 degree line per gap, from a full height left of the edge', () => {
    const { ctx } = target();

    hatchPlate(ctx, 10, 10, () => {}, { hatchGap: 5 });

    const moves = ctx.calls.filter((c) => c.name === 'moveTo').map((c) => c.args);
    expect(moves).toEqual([[-10, 10], [-5, 10], [0, 10], [5, 10]]);
    expect(ctx.calls.filter((c) => c.name === 'lineTo')[0].args).toEqual([0, 0]);
  });

  it('floors a zero or negative gap at one pixel instead of hanging the loop', () => {
    const { ctx } = target();

    hatchPlate(ctx, 10, 10, () => {}, { hatchGap: -4 });

    expect(count(ctx, 'moveTo')).toBe(20);
  });

  it('uses the default ink and width, and the caller\'s when given', () => {
    const a = target();
    const b = target();

    hatchPlate(a.ctx, 10, 10, () => {}, {});
    hatchPlate(b.ctx, 10, 10, () => {}, { hatchInk: 'red', hatchLine: 3 });

    const strokeOf = (ctx) => ctx.calls.find((c) => c.name === 'stroke');
    expect(strokeOf(a.ctx)).toMatchObject({ stroke: 'rgba(237, 242, 247,.18)', line: 0.6 });
    expect(strokeOf(b.ctx)).toMatchObject({ stroke: 'red', line: 3 });
  });
});

describe('unknownMask', () => {
  const OPTS = { radius: 20, grid: 2 };
  const at = (m, x, y) => m.alpha[(y / m.gp) * m.cols + x / m.gp];

  it('is null when no unrated place can reach the frame', () => {
    expect(unknownMask([], [{ x: 10, y: 10, rid: 'A' }], 100, 100, OPTS)).toBeNull();
    expect(unknownMask([{ x: 9999, y: 0, rid: 'A' }], [], 100, 100, OPTS)).toBeNull();
  });

  it('is the lone place\'s coverage over the threshold, capped at one, at its own cell', () => {
    const m = unknownMask([{ x: 40, y: 40, rid: 'A' }], [], 100, 100, OPTS);

    expect(at(m, 40, 40)).toBeCloseTo(Math.min(1, (1 - Math.exp(-1 / 1.15)) / 0.45), 6);
    expect(at(m, 98, 98)).toBe(0);
  });

  it('yields to a rated place standing on the same ground', () => {
    const lone = unknownMask([{ x: 40, y: 40, rid: 'A' }], [], 100, 100, OPTS);
    const covered = unknownMask([{ x: 40, y: 40, rid: 'A' }], [{ x: 40, y: 40, rid: 'A' }], 100, 100, OPTS);

    expect(at(lone, 40, 40)).toBeGreaterThan(0.9);
    expect(at(covered, 40, 40)).toBe(0);
  });

  it('fades another region\'s places almost to nothing under a focus', () => {
    const m = unknownMask([{ x: 40, y: 40, rid: 'B' }], [], 100, 100, { ...OPTS, focus: 'A' });

    expect(at(m, 40, 40)).toBeLessThan(0.001);
  });

  it('defaults its radius and grid when given no options', () => {
    const m = unknownMask([{ x: 40, y: 40, rid: 'A' }], [], 400, 100);

    expect(m.gp).toBe(4);
    expect(m.cols).toBe(101);
  });
});

describe('paintMask', () => {
  it('draws nothing for a null mask', () => {
    const t = target();

    expect(paintMask(t, null, {}, () => {})).toBe(false);
    expect(t.ctx.calls).toEqual([]);
  });

  it('textures a temp canvas, multiplies it by the mask and draws it through the hard clip', () => {
    const t = target();
    const mask = { cols: 2, rows: 2, gp: 50, alpha: new Float32Array([1, 0.5, 0, 0.25]) };
    const rule = [];

    const drawn = paintMask(t, mask, { opacity: 0.4, conf: 0.5, blur: 2 }, (tc) => rule.push(tc));

    expect(drawn).toBe(true);
    expect(rule).toHaveLength(1);
    expect(names(t.ctx)).toEqual(['save', 'drawImage', 'restore']);
    const draw = t.ctx.calls.find((c) => c.name === 'drawImage');
    expect(draw).toMatchObject({ alpha: 0.4, filter: 'none', op: 'source-over' });
    expect(draw.args.slice(1)).toEqual([0, 0, 100, 50]);
    const [, mc] = stub.allContexts.slice(-2);
    expect(mc.calls.find((c) => c.name === 'drawImage').filter).toBe(`blur(${2 + 0.5 * 2.6}px)`);
  });

  it('writes the mask into a white canvas, alpha = value x 255', () => {
    const t = target();
    const mask = { cols: 2, rows: 1, gp: 50, alpha: new Float32Array([1, 0.5]) };

    paintMask(t, mask, {}, () => {});

    const putted = stub.allContexts.flatMap((c) => c.calls).find((c) => c.name === 'putImageData');
    expect(Array.from(putted.args[0].data)).toEqual([255, 255, 255, 255, 255, 255, 255, 128]);
  });

  it('takes the soft route through applySoftMask when clipPath and clipSoft are both set', () => {
    const t = target();
    const mask = { cols: 1, rows: 1, gp: 50, alpha: new Float32Array([1]) };

    paintMask(t, mask, { clipPath: {}, clipSoft: 3 }, () => {});

    expect(names(t.ctx)).toEqual(['save', 'drawImage', 'restore']);
    expect(stub.allContexts.some((c) => c.filter === 'blur(3px)')).toBe(true);
  });

  it('clamps an opacity above one and defaults an absent one to full strength', () => {
    const mask = { cols: 1, rows: 1, gp: 50, alpha: new Float32Array([1]) };
    const over = target();
    const absent = target();

    paintMask(over, mask, { opacity: 9 }, () => {});
    paintMask(absent, mask, {}, () => {});

    const alphaOf = (t) => t.ctx.calls.find((c) => c.name === 'drawImage').alpha;
    expect(alphaOf(over)).toBe(1);
    expect(alphaOf(absent)).toBe(1);
  });
});

describe('paintUnknownLayer', () => {
  it('is false and silent when no unrated place reaches the frame', () => {
    const t = target();

    expect(paintUnknownLayer(t, [], [], { radius: 20 })).toBe(false);
    expect(t.ctx.calls).toEqual([]);
  });

  it('rules the hatch on a temp canvas and draws it through the clip', () => {
    const t = target();

    const drawn = paintUnknownLayer(t, [{ x: 40, y: 20, rid: 'A' }], [], { radius: 20, hatchGap: 10 });

    expect(drawn).toBe(true);
    const textured = stub.allContexts.find((c) => c !== t.ctx && c.calls.some((k) => k.name === 'stroke'));
    expect(textured.calls.filter((k) => k.name === 'moveTo').length).toBeGreaterThan(5);
  });

  it('tolerates absent options', () => {
    expect(paintUnknownLayer(target(), [{ x: 40, y: 20, rid: 'A' }], [])).toBe(true);
  });
});

describe('paintStandDownLayer', () => {
  it('veils the temp canvas, then rules the cool grey hatch', () => {
    const t = target();

    const drawn = paintStandDownLayer(t, [{ x: 40, y: 20, rid: 'A' }], [], { radius: 20 });

    expect(drawn).toBe(true);
    const textured = stub.allContexts.find((c) => c.calls.some((k) => k.name === 'fillRect'));
    expect(textured.calls.find((k) => k.name === 'fillRect')).toMatchObject({ fill: 'rgba(16,15,19,.66)' });
    expect(textured.calls.find((k) => k.name === 'fillRect').args).toEqual([0, 0, 100, 50]);
    expect(textured.calls.find((k) => k.name === 'stroke')).toMatchObject({
      stroke: 'rgba(184,197,220,.5)', line: 1.2,
    });
  });

  it('takes the disc radius from standRadius, so a wider reach covers more ground', () => {
    const wide = target();
    const narrow = target();
    const stood = [{ x: 40, y: 20, rid: 'A' }];

    paintStandDownLayer(wide, stood, [], { radius: 10, standRadius: 40 });
    paintStandDownLayer(narrow, stood, [], { radius: 10 });

    const maskAt = (n) => stub.allContexts.flatMap((c) => c.calls)
      .filter((c) => c.name === 'putImageData')[n].args[0];
    const lit = (img) => Array.from(img.data).filter((v, i) => i % 4 === 3 && v > 0).length;
    expect(lit(maskAt(0))).toBeGreaterThan(lit(maskAt(1)));
  });

  it('tolerates absent options', () => {
    expect(paintStandDownLayer(target(), [{ x: 40, y: 20, rid: 'A' }], [])).toBe(true);
  });
});

describe('point helpers', () => {
  it('maskPoints projects each spot to x, y and its region', () => {
    const pts = maskPoints([{ rid: 'A', lat: 1 }, { rid: 'B', lat: 2 }], (s) => [s.lat * 10, s.lat * 20]);

    expect(pts).toEqual([{ x: 10, y: 20, rid: 'A' }, { x: 20, y: 40, rid: 'B' }]);
  });

  it('maskPoints treats a non-array as no spots', () => {
    expect(maskPoints(undefined, () => [0, 0])).toEqual([]);
    expect(maskPoints('nope', () => [0, 0])).toEqual([]);
  });

  it('withStoodField returns the same array when the stood list is absent or empty', () => {
    const pts = [{ x: 1, y: 1, sc: 3, rid: 'A' }];

    expect(withStoodField(pts, undefined, () => [0, 0])).toBe(pts);
    expect(withStoodField(pts, [], () => [0, 0])).toBe(pts);
    expect(withStoodField(pts, 'x', () => [0, 0])).toBe(pts);
  });

  it('withStoodField appends the stood places scored at STOOD_FIELD_SCORE', () => {
    const pts = [{ x: 1, y: 1, sc: 3, rid: 'A' }];

    const out = withStoodField(pts, [{ rid: 'B', lat: 5 }], (s) => [s.lat, s.lat]);

    expect(out).toEqual([pts[0], { x: 5, y: 5, rid: 'B', sc: STOOD_FIELD_SCORE }]);
    expect(pts).toHaveLength(1);
  });

  it('ratedMaskPoints keeps only points with a finite numeric score', () => {
    const pts = [
      { sc: 3 }, { sc: 0 }, { sc: null }, { sc: undefined }, { sc: NaN }, { sc: Infinity }, { sc: '4' },
    ];

    expect(ratedMaskPoints(pts)).toEqual([{ sc: 3 }, { sc: 0 }]);
  });
});
