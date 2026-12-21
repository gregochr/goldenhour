import { describe, it, expect } from 'vitest';
import { contrast } from './colourContrast.js';
import { installCanvasStub } from './heatFieldCanvasStub.js';
import { field } from '../utils/heatFieldKernel.js';
import { fadeAt } from '../utils/heatHandover.js';
import { paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';

/**
 * Fell F4b review P1: the light heat field's "ink bloom", the subtractive twin of dark's additive ember. The kernel's
 * own ImageData is composited by hand over Light Gray's land (#EFEFEF) the way the canvas does it (the field
 * source-over at the layer opacity, then the bloom multiplied), so the pinned numbers are the rendered core of a cell.
 */

installCanvasStub();

const LAND = [239, 239, 239];
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** A dense 7x7 block of equal scores, so the middle cell has full coverage and the blended score is exactly sc. */
const block = (sc) => {
  const pts = [];
  for (let i = 0; i < 7; i += 1) for (let j = 0; j < 7; j += 1) pts.push({ x: 60 + i * 8, y: 60 + j * 8, sc, rid: 'A' });
  return pts;
};

/** The middle cell of a 120px field, composited over the land the way the canvas does. */
function core(theme, sc, extra = {}) {
  const pal = paletteFor(theme);
  const f = field(block(sc), 120, 120, {
    ramp: rampFor(theme).rgb,
    bloom: 1,
    bloomRGB: pal.bloom,
    bloomA: pal.bloomA == null ? undefined : pal.bloomA,
    alpha: pal.fieldAlpha == null ? undefined : pal.fieldAlpha,
    ...extra,
  });
  const k = (Math.round(84 / f.gp) * f.cols + Math.round(84 / f.gp)) * 4;
  const op = pal.fieldOpacity;
  const a = (f.img.data[k + 3] / 255) * op;
  let out = LAND.map((v, i) => v * (1 - a) + f.img.data[k + i] * a);
  const b = f.bloomImg.data;
  const ab = b[k + 3] / 255;
  out = out.map((v, i) => (pal.bloomComposite === 'multiply'
    ? v * (1 - ab) + v * (b[k + i] / 255) * ab
    : Math.min(255, v + b[k + i] * ab)));
  return out;
}

describe('the light ink bloom (P1)', () => {
  it('is a subtractive ink bloom: multiply, in the 5-star ramp colour', () => {
    const light = paletteFor('light');
    expect(light.bloomComposite).toBe('multiply');
    expect(light.bloom).toEqual([196, 62, 16]);
  });

  it('lifts a 5-star core to at least 2.5:1 against Light Gray land', () => {
    expect(contrast(hex(core('light', 5)), '#EFEFEF')).toBeGreaterThanOrEqual(2.5);
  });

  it('leaves a 3-star core quiet: at most about 2.1:1', () => {
    expect(contrast(hex(core('light', 3)), '#EFEFEF')).toBeLessThanOrEqual(2.1);
  });

  /* Owner, 2026-12-19: 4 and 5 stars did not read warm in light. The painted colour is what a reader sees, so pin it:
     at a lone pin's coverage (about 0.6) and at the street-zoom floor of the handover, 3, 4 and 5 stars must each be
     visibly off the ground, warm (red over blue), and clearly stepped apart. */
  it('paints 4 and 5 stars warm and clearly apart from 3 at the street-zoom floor, on the light ground', () => {
    const pal = paletteFor('light');
    const ground = [219, 228, 238];
    const floor = fadeAt(14, pal.heatFloor ?? undefined).heat * pal.fieldOpacity;
    const paint = (sc) => {
      const f = field([{ x: 60, y: 60, sc, rid: 'A' }], 120, 120, {
        ramp: rampFor('light').rgb, bloom: 1, bloomRGB: pal.bloom, bloomA: pal.bloomA, alpha: pal.fieldAlpha, radius: 30,
      });
      const k = (15 * f.cols + 15) * 4;
      const a = (f.img.data[k + 3] / 255) * floor;
      let out = ground.map((v, i) => v * (1 - a) + f.img.data[k + i] * a);
      const ab = (f.bloomImg.data[k + 3] / 255) * floor;
      out = out.map((v, i) => v * (1 - ab) + v * (f.bloomImg.data[k + i] / 255) * ab);
      return out;
    };
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const [p3, p4, p5] = [3, 4, 5].map(paint);
    [p3, p4, p5].forEach((p) => {
      expect(p[0] - p[2], 'warm: red leads blue').toBeGreaterThan(0);
      expect(dist(p, ground)).toBeGreaterThan(30);
    });
    expect(dist(p4, p3)).toBeGreaterThan(45);
    expect(dist(p5, p4)).toBeGreaterThan(30);
    expect(dist(p4, ground)).toBeGreaterThan(100);
  });

  it('climbs from 3 to 4 to 5 stars', () => {
    const c = [3, 4, 5].map((s) => contrast(hex(core('light', s)), '#EFEFEF'));
    expect(c[1]).toBeGreaterThan(c[0]);
    expect(c[2]).toBeGreaterThan(c[1]);
  });

  it('keeps the bloom out of empty ground and below the 3-star gate', () => {
    const pal = paletteFor('light');
    const f = field(block(5), 120, 120, {
      ramp: rampFor('light').rgb, bloom: 1, bloomRGB: pal.bloom, bloomA: pal.bloomA, alpha: pal.fieldAlpha,
    });
    expect(f.img.data[3]).toBe(0);
    expect(f.bloomImg.data[3]).toBe(0);
    const k = (Math.round(84 / f.gp) * f.cols + Math.round(84 / f.gp)) * 4;
    const quiet = field(block(3), 120, 120, {
      ramp: rampFor('light').rgb, bloom: 1, bloomRGB: pal.bloom, bloomA: pal.bloomA, alpha: pal.fieldAlpha,
    });
    expect(quiet.bloomImg.data[k + 3]).toBe(0);
  });
});
