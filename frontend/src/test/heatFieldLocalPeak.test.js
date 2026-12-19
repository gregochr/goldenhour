import { describe, it, expect } from 'vitest';
import { LOCAL_PEAK_FRACTION, field, localPeak } from '../utils/heatFieldKernel.js';
import { GEO_FIELD_ALPHA } from '../utils/heatFieldDraw.js';
import { thumbDrawOptions } from '../utils/heatThumbPaint.js';
import { paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';
import { installCanvasStub } from './heatFieldCanvasStub.js';
import {
  composite, contrast, deltaE2000, luminance,
} from './colourContrast.js';

/**
 * The local peak (docs/engineering/reference/map-tab.md, "the heat field's local peak"): the field's score at a cell is the
 * regional mean, lifted near a rated place toward that place's own score, so four 4-star coast pins inside a ring of
 * poor and stood-down places keep a warm core instead of blending to a grey 2.7 star mean.
 */

installCanvasStub();

const W = 400;
const H = 400;
const R = 40;
const RP = R * LOCAL_PEAK_FRACTION;
const GP = 4;
/** An identity ramp: the red byte is the score times 40, so a cell decodes straight back to its score. */
const SCORE_RAMP = (s) => [s * 40, 0, 0];
const decode = (f, x, y) => f.img.data[((y / f.gp) * f.cols + x / f.gp) * 4] / 40;
const alphaAt = (f, x, y) => f.img.data[((y / f.gp) * f.cols + x / f.gp) * 4 + 3];

/** The plain distance-weighted mean at (x, y), the way the kernel's first pass computes it. */
function meanAt(pts, x, y) {
  let sw = 0;
  let sws = 0;
  pts.forEach((p) => {
    const d2 = (x - p.x) ** 2 + (y - p.y) ** 2;
    if (d2 > 6 * R * R) return;
    const wt = Math.exp(-d2 / (R * R));
    sw += wt;
    sws += wt * p.sc;
  });
  return sws / sw;
}

/** The four coast pins at 4 stars, close together in the middle, inside a ring of 20 poor and stood-down places. */
function fourPinsInRing() {
  const pins = [[192, 192], [208, 192], [192, 208], [208, 208]].map(([x, y]) => ({ x, y, sc: 4, rid: 'A' }));
  const ring = Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * 2 * Math.PI;
    return {
      x: 200 + 36 * Math.cos(a), y: 200 + 36 * Math.sin(a), sc: i % 2 ? 1 : 1.8, rid: 'A',
    };
  });
  return { pins, ring, all: [...pins, ...ring] };
}

describe.each([['dark'], ['light']])('the local peak, %s ramp', (theme) => {
  const ramp = rampFor(theme).rgb;
  const warmth = (c) => c[0] - c[2];
  const colourAt = (f, x, y) => {
    const k = ((y / f.gp) * f.cols + x / f.gp) * 4;
    return Array.from(f.img.data.slice(k, k + 3));
  };

  it('keeps each 4-star pin warm where the plain mean is cool, and the warmth falls off with distance', () => {
    const { pins, all } = fourPinsInRing();
    const f = field(all, W, H, { radius: R, grid: GP, ramp, localPeak: true });
    const plain = ramp(meanAt(all, 192, 192));

    pins.forEach((p) => {
      expect(warmth(colourAt(f, p.x, p.y)), `pin ${p.x},${p.y}`).toBeGreaterThan(40);
    });
    expect(meanAt(all, 192, 192)).toBeLessThan(3);
    expect(warmth(plain), 'the mean alone would be cool').toBeLessThan(0);

    // A lone pin: warmth at 0, 0.5R and 1.4R (outside the lift) strictly falls.
    const lone = [{ x: 200, y: 200, sc: 4, rid: 'A' }, ...Array.from({ length: 20 }, (_, i) => ({
      x: 200 + 44 * Math.cos((i / 20) * 2 * Math.PI), y: 200 + 44 * Math.sin((i / 20) * 2 * Math.PI), sc: 1.4, rid: 'A',
    }))];
    const g = field(lone, W, H, { radius: R, grid: GP, ramp, localPeak: true });
    expect(warmth(colourAt(g, 200, 200))).toBeGreaterThan(40);
    // The score itself (not the ramp's colour, which is not monotone below 3 stars) falls off with distance.
    const s = field(lone, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true });
    const along = [0, 8, 16, 24, 32].map((d) => decode(s, 200 + d, 200));
    for (let i = 1; i < along.length; i += 1) expect(along[i], `step ${i}`).toBeLessThan(along[i - 1]);
    expect(along[0]).toBeCloseTo(4, 1);
    expect(along[4]).toBeLessThan(3);
  });
});

describe('the local peak, as a score', () => {
  it('lifts the pin to its own score and fades to the mean by about 2.45 Rp', () => {
    const { all } = fourPinsInRing();
    const f = field(all, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true });
    expect(decode(f, 192, 192)).toBeCloseTo(4, 1);
    const mean = meanAt(all, 192, 192);
    expect(mean).toBeLessThan(2.5);
  });

  it('leaves a cell beyond 2.45 Rp of every pin byte-equal to the plain mean', () => {
    // Every low place scores 2, so none sits above the cell's mean (2 plus a sliver of the far pin): only the pin could lift.
    const lows = [{ x: 200, y: 200, sc: 2, rid: 'A' }, { x: 230, y: 200, sc: 2, rid: 'A' }, { x: 170, y: 230, sc: 2, rid: 'A' }];
    const pin = { x: 200 + 2.6 * RP, y: 200, sc: 5, rid: 'A' };
    const all = [...lows, pin];
    const f = field(all, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true });
    // The cell at (200, 200) is 2.6 Rp from the pin: past the lift's cutoff, so only the mean remains.
    expect(f.img.data[((200 / GP) * f.cols + 200 / GP) * 4]).toBe(Math.round(meanAt(all, 200, 200) * 40));
  });

  it('never lowers a cell: every cell is at least its plain mean', () => {
    const pts = Array.from({ length: 30 }, (_, i) => ({
      x: 40 + ((i * 97) % 320), y: 40 + ((i * 61) % 320), sc: 1 + ((i * 7) % 9) / 2, rid: 'A',
    }));
    const f = field(pts, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true });
    let checked = 0;
    for (let y = 0; y < H; y += GP) {
      for (let x = 0; x < W; x += GP) {
        if (alphaAt(f, x, y) === 0) continue;
        checked += 1;
        expect(f.img.data[((y / GP) * f.cols + x / GP) * 4], `${x},${y}`).toBeGreaterThanOrEqual(Math.round(meanAt(pts, x, y) * 40));
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('is never lifted by a stood-down (1 star) place or one scoring below the mean', () => {
    const pts = [
      { x: 200, y: 200, sc: 1, rid: 'A' }, { x: 216, y: 200, sc: 3, rid: 'A' }, { x: 184, y: 200, sc: 3, rid: 'A' },
      { x: 200, y: 216, sc: 2.5, rid: 'A' },
    ];
    const f = field(pts, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true });
    [[200, 200], [196, 204], [212, 200]].forEach(([x, y]) => {
      const mean = meanAt(pts, x, y);
      const lifted = decode(f, x, y);
      const bestNear = Math.max(...pts.filter((p) => p.sc > mean).map((p) => p.sc));
      // At (200, 200) only the 3-star neighbours may lift; the 1-star pin under the cursor never does.
      expect(lifted).toBeLessThanOrEqual(bestNear + 0.03);
      expect(lifted).toBeGreaterThanOrEqual(mean - 0.03);
    });
    expect(decode(f, 200, 200)).toBeLessThan(3);
    const stoodOnly = [{ x: 200, y: 200, sc: 1, rid: 'A' }, { x: 220, y: 200, sc: 1, rid: 'A' }];
    const g = field(stoodOnly, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true });
    expect(decode(g, 200, 200)).toBeCloseTo(1, 1);
  });

  it('leaves coverage (alpha) alone: the lift changes colour, not how much ground is painted', () => {
    const { all } = fourPinsInRing();
    const f = field(all, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true });
    let sw = 0;
    all.forEach((p) => { sw += Math.exp(-((200 - p.x) ** 2 + (200 - p.y) ** 2) / (R * R)); });
    expect(alphaAt(f, 200, 200)).toBe(Math.round((1 - Math.exp(-sw / 1.15)) * 206));
  });

  it('feeds the bloom the lifted score, so a warm core also glows', () => {
    const { all } = fourPinsInRing();
    const f = field(all, W, H, {
      radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true, bloom: true, bloomRGB: [10, 20, 30], bloomFrom: 3,
    });
    const k = ((192 / GP) * f.cols + 192 / GP) * 4;
    expect(f.bloomImg.data[k + 3]).toBeGreaterThan(0);
  });

  it('does not lift from a region the focus dims', () => {
    const pts = [
      { x: 200, y: 200, sc: 5, rid: 'B' }, { x: 200, y: 215, sc: 1, rid: 'A' }, { x: 215, y: 200, sc: 1, rid: 'A' },
    ];
    const f = field(pts, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, localPeak: true, focus: 'A' });
    expect(decode(f, 200, 200)).toBeCloseTo(1, 1);
  });
});

describe('localPeak', () => {
  it('returns the mean for a point at or below it, and beyond 6 rp2', () => {
    expect(localPeak(3, 2, 0, 100)).toBe(3);
    expect(localPeak(3, 3, 0, 100)).toBe(3);
    expect(localPeak(2, 5, 601, 100)).toBe(2);
  });

  it('is the point\'s own score at distance 0 and falls off as a Gaussian toward the mean', () => {
    expect(localPeak(2, 4, 0, 100)).toBe(4);
    const e6 = Math.exp(-6);
    expect(localPeak(2, 4, 100, 100)).toBeCloseTo(2 + 2 * ((Math.exp(-1) - e6) / (1 - e6)), 10);
    expect(localPeak(2, 4, 50, 100)).toBeGreaterThan(localPeak(2, 4, 100, 100));
  });
});

describe('the thumbnail paints the same warm core', () => {
  const CARD = { key: '2026-12-05:SUNRISE', date: '2026-12-05', verdict: 'GO', confidence: 'high' };
  const splits = {
    hatched: false,
    pointSplit: { within: [], beyond: [] },
    unratedSplit: { within: [], beyond: [] },
    stoodSplit: { within: [], beyond: [] },
    hasBeyond: false,
  };

  it.each([['dark'], ['light']])('is warm at the pin through thumbDrawOptions (%s)', (theme) => {
    const palette = paletteFor(theme);
    const ramp = rampFor(theme);
    const opts = thumbDrawOptions(CARD, {
      cardWidth: 200, splits, todayStr: '2026-12-05', fitTo: null, shaped: false, groundSets: null, palette, ramp,
    });
    const cx = 100;
    const cy = 60;
    const pin = { x: cx, y: cy, sc: 4, rid: 'A' };
    const lows = Array.from({ length: 20 }, (_, i) => ({
      x: cx + 0.8 * opts.radius * Math.cos((i / 20) * 2 * Math.PI),
      y: cy + 0.8 * opts.radius * Math.sin((i / 20) * 2 * Math.PI),
      sc: i % 2 ? 1 : 1.8,
      rid: 'A',
    }));
    const f = field([pin, ...lows], 200, 120, opts);
    const k = ((cy / f.gp) * f.cols + cx / f.gp) * 4;
    expect(f.img.data[k] - f.img.data[k + 2]).toBeGreaterThan(40);
  });
});

describe('the light ramp\'s low stops', () => {
  // The two grounds a poor field really sits on. The thumbnail paints the field at GEO_FIELD_ALPHA (206 of 255, fixed by the geo host in both themes, not the palette's fieldAlpha) under the blit's 0.92,
  // clipped to the land plate; the live map paints it at alpha 255 and opacity 1 over the Esri Light Gray land (taken as
  // #E3E3E1: the tile server is not reachable from the build, so this is the documented constant, not a sample).
  const PLATE = paletteFor('light').heat.plate;
  const SEA = paletteFor('light').heat.sea;
  const ESRI_LAND = '#E3E3E1';
  const THUMB_ALPHA = (GEO_FIELD_ALPHA / 255) * 0.92;
  const MAP_ALPHA = 1;
  const stops = rampFor('light');
  const LOW = [1, 2.2, 2.8];
  const hexAt = (s) => stops.hex(s);

  it.each(LOW)('%s stars is at least ΔE2000 6 from the thumbnail plate (composited at the thumbnail alpha) and from the live land', (s) => {
    expect(deltaE2000(composite(hexAt(s), PLATE, THUMB_ALPHA), PLATE), 'thumbnail').toBeGreaterThanOrEqual(6);
    expect(deltaE2000(composite(hexAt(s), ESRI_LAND, MAP_ALPHA), ESRI_LAND), 'map').toBeGreaterThanOrEqual(6);
  });

  it('still reads on a low-confidence thumbnail (the haze thins the alpha by up to 17%)', () => {
    LOW.forEach((s) => {
      expect(deltaE2000(composite(hexAt(s), PLATE, THUMB_ALPHA * 0.83), PLATE), `${s}`).toBeGreaterThanOrEqual(5);
    });
  });

  it('step apart from each other, raw and as the thumbnail composites them', () => {
    const seq = [1, 2.2, 2.8].map(hexAt);
    for (let i = 1; i < seq.length; i += 1) {
      expect(deltaE2000(seq[i - 1], seq[i]), `raw ${i}`).toBeGreaterThanOrEqual(4);
      expect(deltaE2000(composite(seq[i - 1], PLATE, THUMB_ALPHA), composite(seq[i], PLATE, THUMB_ALPHA)), `thumb ${i}`).toBeGreaterThanOrEqual(3.5);
      expect(luminance(seq[i]), seq[i]).toBeLessThan(luminance(seq[i - 1]));
    }
  });

  it('keeps the thumbnail plate apart from the sea it sits in (the coast stroke carries the rest)', () => {
    expect(deltaE2000(PLATE, SEA)).toBeGreaterThanOrEqual(4);
    expect(contrast(paletteFor('light').heat.coastStroke, PLATE)).toBeGreaterThanOrEqual(2);
  });

  it('leave 3 stars and above exactly as they were', () => {
    expect([3, 3.2, 3.9, 4.3, 5].map(hexAt)).toEqual(['#D2A06A', '#D3965C', '#D9772A', '#BD501B', '#A33A17']);
  });
});

describe('the local peak is opt-in (the aurora field never takes it)', () => {
  const pts = [{ x: 200, y: 200, sc: 4, rid: 'A' }, ...Array.from({ length: 12 }, (_, i) => ({
    x: 200 + 30 * Math.cos((i / 12) * 2 * Math.PI), y: 200 + 30 * Math.sin((i / 12) * 2 * Math.PI), sc: 1, rid: 'A',
  }))];
  const plain = (opts) => Array.from(field(pts, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP, ...opts }).img.data);

  it('is off by default: the field is the plain mean, byte for byte', () => {
    const f = field(pts, W, H, { radius: R, grid: GP, ramp: SCORE_RAMP });
    expect(decode(f, 200, 200)).toBeCloseTo(Math.round(meanAt(pts, 200, 200) * 40) / 40, 5);
    expect(plain({})).not.toEqual(plain({ localPeak: true }));
    expect(plain({ localPeak: false })).toEqual(plain({}));
  });

  it('a sky-ratings thumbnail asks for it (the aurora thumbnail and an injected-ramp map host do not: their own tests)', () => {
    expect(thumbDrawOptions(
      { key: 'k', date: '2026-12-05', verdict: 'GO', confidence: 'high' },
      {
        cardWidth: 200,
        splits: {
          hatched: false, pointSplit: { within: [], beyond: [] }, unratedSplit: { within: [], beyond: [] },
          stoodSplit: { within: [], beyond: [] }, hasBeyond: false,
        },
        todayStr: '2026-12-05', fitTo: null, shaped: false, groundSets: null, palette: paletteFor('dark'), ramp: rampFor('dark'),
      },
    ).localPeak).toBe(true);
  });

  it('fades to exactly zero at the cutoff (no ring)', () => {
    expect(localPeak(2, 4, 6 * 100 - 1e-9, 100)).toBeCloseTo(2, 6);
    expect(localPeak(2, 4, 6 * 100, 100)).toBeCloseTo(2, 6);
  });
});
