import { describe, it, expect } from 'vitest';
import { contourLines, coverageOf, planOutsidePicks } from '../utils/heatFieldContours.js';
import { installCanvasStub, PATH_METHODS } from './heatFieldCanvasStub.js';
import { paintOutline, paintVeil } from './heatHost.js';

/**
 * The contours module, tested directly (code-quality plan, Phase 3): the coverage grid, the
 * marching-squares table (every one of the sixteen cases), the plan and its two painters.
 * `heatFieldOutside.test.js` pins the same through the barrel.
 */

const stub = installCanvasStub((c) => ({
  stroke: c.strokeStyle, line: c.lineWidth, dash: c.dash, alpha: c.globalAlpha, filter: c.filter,
}));

const names = (ctx) => ctx.calls.map((c) => c.name).filter((n) => !PATH_METHODS.includes(n));
const point = (x, y, rid = 'A') => ({ x, y, rid });
const r2 = (v) => Math.round(v * 100) / 100;
const key = (line) => line.map(([x, y]) => `${r2(x)},${r2(y)}`).sort().join(' | ');

describe('coverageOf', () => {
  const AREA = {
    w: 100, h: 100, radius: 20, gp: 2,
  };

  it('is flagged empty, and all zero, when no place can reach the frame', () => {
    const g = coverageOf([point(9999, 9999)], AREA);

    expect(g.empty).toBe(true);
    expect(g.cols).toBe(51);
    expect(g.rows).toBe(51);
    expect(Math.max(...g.values)).toBe(0);
  });

  it('is one place\'s own coverage at its cell, falling to zero beyond the cut-off', () => {
    const g = coverageOf([point(40, 40)], AREA);

    expect(g.empty).toBe(false);
    expect(g.values[20 * g.cols + 20]).toBeCloseTo(1 - Math.exp(-1 / 1.15), 6);
    expect(g.values[(g.rows - 1) * g.cols + g.cols - 1]).toBe(0);
  });

  it('fades another region\'s places almost to nothing under a focus', () => {
    const g = coverageOf([point(40, 40, 'B')], AREA, 'A');

    expect(g.values[20 * g.cols + 20]).toBeLessThan(0.001);
  });
});

describe('contourLines', () => {
  const grid2 = (code) => new Float32Array([
    code & 8 ? 1 : 0, code & 4 ? 1 : 0,
    code & 1 ? 1 : 0, code & 2 ? 1 : 0,
  ]);

  it.each([...Array(16).keys()])('case %i yields the expected number of polylines', (code) => {
    const lines = contourLines(grid2(code), 2, 2, 0.5);

    const expected = code === 0 || code === 15 ? 0 : (code === 5 || code === 10 ? 2 : 1);
    expect(lines).toHaveLength(expected);
    lines.forEach((l) => expect(l).toHaveLength(2));
  });

  it('puts each crossing half-way along its edge on a 0/1 grid', () => {
    expect(key(contourLines(grid2(8), 2, 2, 0.5)[0])).toBe('0,0.5 | 0.5,0');
    expect(key(contourLines(grid2(2), 2, 2, 0.5)[0])).toBe('0.5,1 | 1,0.5');
    expect(key(contourLines(grid2(3), 2, 2, 0.5)[0])).toBe('0,0.5 | 1,0.5');
    expect(key(contourLines(grid2(6), 2, 2, 0.5)[0])).toBe('0.5,0 | 0.5,1');
  });

  it('resolves a saddle by the centre mean: joined through the centre above, apart below', () => {
    const diag = new Float32Array([1, 0, 0, 1]);
    const anti = new Float32Array([0, 1, 1, 0]);

    const sorted = (grid, level) => contourLines(grid, 2, 2, level).map(key).sort();

    // `diag` has its hot corners at the top-left and bottom-right, `anti` at the top-right and bottom-left.
    expect(sorted(diag, 0.5)).toEqual(['0,0.5 | 0.5,1', '0.5,0 | 1,0.5'].sort());
    expect(sorted(diag, 0.51)).toEqual(['0,0.49 | 0.49,0', '0.51,1 | 1,0.51'].sort());
    expect(sorted(anti, 0.5)).toEqual(['0,0.5 | 0.5,0', '0.5,1 | 1,0.5'].sort());
    expect(sorted(anti, 0.51)).toEqual(['0,0.51 | 0.49,1', '0.51,0 | 1,0.49'].sort());
  });

  it('closes a loop around one hot cell, repeating its first point at the end', () => {
    const lines = contourLines(new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0]), 3, 3, 0.5);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveLength(5);
    expect(lines[0][0]).toEqual(lines[0][4]);
  });

  it('keeps an open line open and lists it before the loops', () => {
    // Left half cold, right half hot in a 3 wide grid, plus a hot island at the far right bottom.
    const values = new Float32Array([
      0, 1, 1, 0,
      0, 1, 1, 0,
      0, 1, 1, 0,
    ]);

    const lines = contourLines(values, 4, 3, 0.5);

    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual([[0.5, 0], [0.5, 1], [0.5, 2]]);
    expect(lines[1]).toEqual([[2.5, 0], [2.5, 1], [2.5, 2]]);
  });

  it('interpolates linearly: a lower level moves the crossing toward the low value', () => {
    const values = new Float32Array([0, 1, 0, 1]);

    expect(contourLines(values, 2, 2, 0.25)[0].map(([x]) => x)).toEqual([0.25, 0.25]);
  });
});

describe('planOutsidePicks', () => {
  const W = 200;
  const H = 120;

  it('has no veil when no outside place can reach the frame', () => {
    const plan = planOutsidePicks([], [point(100, 60)], W, H, { radius: 30 });

    expect(plan.veil).toBeNull();
    expect(plan.lines.length).toBeGreaterThan(0);
  });

  it('veils the whole land, and draws no outline, when nothing is allowed', () => {
    const plan = planOutsidePicks([point(100, 60)], [], W, H, { radius: 30 });

    expect(plan.lines).toEqual([]);
    expect(Array.from(plan.veil.alpha).every((a) => a === 1)).toBe(true);
  });

  it('samples at a quarter of the radius, never coarser than 12 px nor finer than the field\'s pitch', () => {
    expect(planOutsidePicks([], [point(100, 60)], W, H, { radius: 40 }).gp).toBe(10);
    expect(planOutsidePicks([], [point(100, 60)], W, H, { radius: 200 }).gp).toBe(12);
    expect(planOutsidePicks([], [point(100, 60)], W, H, { radius: 8, grid: 6 }).gp).toBe(6);
  });

  it('lets the veil yield where allowed coverage is high, and scales the outline to pixels', () => {
    const plan = planOutsidePicks([point(60, 60)], [point(60, 60)], W, H, { radius: 30 });
    const cell = (x, y) => plan.veil.alpha[(y / plan.gp) * plan.veil.cols + x / plan.gp];

    expect(cell(60, 60)).toBe(0);
    const xs = plan.lines.flat().map(([x]) => x);
    expect(Math.max(...xs)).toBeGreaterThan(60);
    expect(Math.min(...xs)).toBeLessThan(60);
  });

  it('defaults its radius from the width when given no options', () => {
    const plan = planOutsidePicks([point(100, 60)], [point(100, 60)], 400, 200);

    expect(plan.gp).toBe(Math.max(4, Math.min((400 * 0.085) / 4, 12)));
  });
});

describe('paintVeil', () => {
  const target = () => {
    const cv = document.createElement('canvas');
    return cv.getContext('2d');
  };

  it('is false for no plan and for a plan with no veil', () => {
    const ctx = target();

    expect(paintVeil(ctx, 100, 50, null)).toBe(false);
    expect(paintVeil(ctx, 100, 50, { veil: null })).toBe(false);
    expect(ctx.calls).toEqual([]);
  });

  it('washes the surface in neutral grey, blurred a pixel more than the hatches', () => {
    const ctx = target();
    const plan = planOutsidePicks([point(50, 25)], [], 100, 50, { radius: 20 });

    expect(paintVeil(ctx, 100, 50, plan, { blur: 2 })).toBe(true);

    const [, mc] = stub.allContexts.slice(-2);
    expect(mc.calls.find((c) => c.name === 'drawImage').filter).toBe('blur(3px)');
    const textured = stub.allContexts.find((c) => c.calls.some((k) => k.name === 'fillRect'));
    expect(textured.fillStyle).toBe('rgba(156,158,160,.18)');
  });

  it('defaults the blur to three plus one and tolerates absent options', () => {
    const plan = planOutsidePicks([point(50, 25)], [], 100, 50, { radius: 20 });

    expect(paintVeil(target(), 100, 50, plan)).toBe(true);
    const [, mc] = stub.allContexts.slice(-2);
    expect(mc.calls.find((c) => c.name === 'drawImage').filter).toBe('blur(4px)');
  });
});

describe('paintOutline', () => {
  const PLAN = { lines: [[[1, 2], [3, 4], [5, 6]], [[7, 8], [9, 10]]] };

  it('is false for no plan and for a plan with no lines', () => {
    const ctx = document.createElement('canvas').getContext('2d');

    expect(paintOutline(ctx, null)).toBe(false);
    expect(paintOutline(ctx, { lines: [] })).toBe(false);
    expect(ctx.calls).toEqual([]);
  });

  it('strokes every polyline as one dashed path inside a save/restore', () => {
    const ctx = document.createElement('canvas').getContext('2d');

    expect(paintOutline(ctx, PLAN, {})).toBe(true);

    expect(names(ctx)).toEqual(['save', 'setLineDash', 'beginPath', 'stroke', 'restore']);
    expect(ctx.calls.filter((c) => c.name === 'moveTo').map((c) => c.args)).toEqual([[1, 2], [7, 8]]);
    expect(ctx.calls.filter((c) => c.name === 'lineTo').map((c) => c.args)).toEqual([[3, 4], [5, 6], [9, 10]]);
    expect(ctx.calls.find((c) => c.name === 'stroke')).toMatchObject({
      stroke: 'rgba(237, 242, 247,.85)', line: 1.4, dash: [5, 3], alpha: 1, filter: 'none',
    });
  });

  it('honours outlineWidth, clamps opacity and clips to the land first', () => {
    const ctx = document.createElement('canvas').getContext('2d');

    paintOutline(ctx, PLAN, { outlineWidth: 3, opacity: 4, clip: () => {} });

    expect(names(ctx).slice(0, 3)).toEqual(['save', 'beginPath', 'clip']);
    expect(ctx.calls.find((c) => c.name === 'stroke')).toMatchObject({ line: 3, alpha: 1 });
  });

  it('tolerates absent options', () => {
    const ctx = document.createElement('canvas').getContext('2d');

    expect(paintOutline(ctx, PLAN)).toBe(true);
  });
});
