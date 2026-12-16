import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AURORA_BLOOM, AURORA_STOPS, auroraRampHex, auroraRampRgb } from '../utils/auroraRamp.js';
import { VIEWLINE_CASING, VIEWLINE_FORECAST, VIEWLINE_LIVE, VIEWLINE_THUMB } from '../utils/palette.js';
import { readableInkOn } from '../utils/windowFirstSpots.js';
import { rampFor } from '../utils/scoreRamp.js';
import { contrast, composite, luminance } from './colourContrast.js';
import { css, DARK, ISLAND, LIGHT, hexToken, lightBody, tokenValue } from './themeCss.js';
import { field, paint } from './heatHost.js';

/**
 * Fell F4c, the aurora "lit" pass (docs/engineering/fell-restyle-plan.md, "F4b: aurora lit addendum" B, C, D). The numbers
 * Claude Design measured with its own scripts are re-derived here from the shipped values, so a drifting stop, casing or
 * curtain alpha fails a test instead of a screenshot.
 */

const STOPS = [1, 2, 3, 4, 5].map((s) => auroraRampHex(s));

// Machado 2009 (severity 1.0), applied in linear RGB: the repo's method (lightPalette.test.js, topicPalette.test.js).
const toLinear = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const VISIONS = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
const toLab = (hex, matrix) => {
  const lin = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16)));
  const [r, g, b] = matrix.map((row) => row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]);
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b;
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [fx, fy, fz] = [f(X / 0.95047), f(Y), f(Z / 1.08883)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};
const deltaE76 = (a, b, matrix) => {
  const [la, lb] = [toLab(a, matrix), toLab(b, matrix)];
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
};
const hexOfRgb = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

/** Every dark colour token that is a warm hex (hue 10 to 60 degrees, clearly saturated): the colours that mean "worth going". */
function warmTokens() {
  const out = [];
  for (const [name, value] of DARK) {
    if (!/^#[0-9A-Fa-f]{6}$/.test(value)) continue;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max - min < 0.3 * max || max < 0.4) continue;
    let h;
    if (max === r) h = ((g - b) / (max - min)) * 60;
    else if (max === g) h = (2 + (b - r) / (max - min)) * 60;
    else h = (4 + (r - g) / (max - min)) * 60;
    if (h < 0) h += 360;
    if (h >= 10 && h <= 60) out.push([name, value.toUpperCase()]);
  }
  return out;
}

describe('the lit aurora ramp (B)', () => {
  it('is the drawn five stops, in both themes: one ramp, no light twin', () => {
    expect(STOPS).toEqual(['#3A4670', '#245E80', '#14968A', '#23E3B2', '#C2FFEC']);
    expect(AURORA_STOPS.map(([, c]) => hexOfRgb(c))).toEqual(STOPS);
    // The tokens that ARE ramp stops follow: the dark block, the island block (which the banner and the map night island read) and
    // no light override at all (the aurora map and banner never draw on a light surface).
    expect(['aurora-ramp-1', 'aurora-ramp-2', 'aurora-ramp-3', 'aurora', 'aurora-strong'].map((t) => hexToken(t))).toEqual(STOPS);
    expect(ISLAND.get('aurora')).toBe(DARK.get('aurora'));
    expect(ISLAND.get('aurora-strong')).toBe(DARK.get('aurora-strong'));
    ['aurora-ramp-1', 'aurora-ramp-2', 'aurora-ramp-3'].forEach((t) => expect(LIGHT.has(t)).toBe(false));
  });

  it('rises strictly in luminance, so brightness alone still ranks the field', () => {
    const l = STOPS.map((h) => luminance(h));
    for (let i = 1; i < l.length; i += 1) expect(l[i]).toBeGreaterThan(l[i - 1]);
  });

  it('keeps the interpolated ramp rising too, every quarter star', () => {
    let prev = -1;
    for (let s = 1; s <= 5; s += 0.25) {
      const l = luminance(auroraRampHex(s));
      expect(l, `score ${s}`).toBeGreaterThan(prev);
      prev = l;
    }
  });

  it('finds the warm tokens it separates from (the scan is not vacuous)', () => {
    const names = warmTokens().map(([n]) => n);
    expect(names.length).toBeGreaterThanOrEqual(3);
    expect(names).toContain('sun');
  });

  it.each(Object.entries(VISIONS))('is at least 10 delta-E76 from every warm token under %s, and 16 from the score ramp peach', (vision, matrix) => {
    const peach = rampFor('dark').hex(5);
    expect(peach.toUpperCase()).toBe('#FFC98E');
    const warm = [...warmTokens().map(([, v]) => v), ...[3.5, 4, 4.5, 5].map((s) => rampFor('dark').hex(s).toUpperCase())];
    STOPS.forEach((stop) => {
      warm.forEach((w) => expect(deltaE76(stop, w, matrix), `${stop} vs ${w}`).toBeGreaterThanOrEqual(10));
    });
    // The two stops that were 8.5 from the peach are the ones the plan names (new stops 4 and 5: at least 16).
    [STOPS[3], STOPS[4]].forEach((stop) => expect(deltaE76(stop, peach, matrix), `${stop} vs peach`).toBeGreaterThanOrEqual(16));
  });

  it('keeps the night-glow violet well clear of the top of the ramp', () => {
    Object.values(VISIONS).forEach((matrix) => {
      expect(deltaE76('#23E3B2', '#8E86D6', matrix)).toBeGreaterThanOrEqual(10);
      expect(deltaE76('#C2FFEC', '#8E86D6', matrix)).toBeGreaterThanOrEqual(10);
    });
  });

  it('prints a readable ink on every stop: white on 1 and 2, dark on 3, 4 and 5 (4.5:1 or better)', () => {
    const inks = STOPS.map((s) => readableInkOn(s));
    expect(inks).toEqual(['#FFFFFF', '#FFFFFF', '#0F172A', '#0F172A', '#0F172A']);
    STOPS.forEach((s, i) => expect(contrast(inks[i], s), s).toBeGreaterThanOrEqual(4.5));
  });
});

describe('the aurora bloom (B)', () => {
  // jsdom has no 2d context; the kernel only needs createImageData and putImageData to build its layers.
  let realGetContext;
  beforeEach(() => {
    realGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData: () => {},
    });
  });
  afterEach(() => { HTMLCanvasElement.prototype.getContext = realGetContext; });

  it('is mint, gated at 4 stars, with a 30px wide pass at full layer strength and a 6px core at 35%', () => {
    expect(AURORA_BLOOM.rgb).toEqual([60, 240, 190]);
    expect(AURORA_BLOOM.from).toBe(4);
    expect(AURORA_BLOOM.a / 255).toBeCloseTo(0.6, 2);
    expect(AURORA_BLOOM.passes).toEqual([{ blur: 30, alpha: 1 }, { blur: 6, alpha: 0.35 }]);
  });

  // The 5-star core, composited the way the browser does: the field over the basemap's sea, then each bloom pass added.
  // `field()` is the kernel's own output, so the alpha it writes is the shipped one; the blur is not modelled, which makes
  // this an upper bound on the sampled pixel.
  const GROUND = [11, 16, 22]; // --color-heat-sea
  const core = (pts, sample) => {
    const f = field(pts, 100, 40, {
      radius: 20, grid: 1, bloom: 1, ramp: auroraRampRgb, bloomRGB: AURORA_BLOOM.rgb, bloomFrom: AURORA_BLOOM.from, bloomA: AURORA_BLOOM.a,
    });
    const at = (img) => { const k = (sample[1] * f.cols + sample[0]) * 4; return [...img.data.slice(k, k + 4)]; };
    const base = at(f.img);
    const glow = at(f.bloomImg);
    const fa = (base[3] / 255) * 0.92;
    const out = [0, 1, 2].map((c) => base[c] * fa + GROUND[c] * (1 - fa));
    AURORA_BLOOM.passes.forEach((p) => {
      [0, 1, 2].forEach((c) => { out[c] = Math.min(255, out[c] + glow[c] * (glow[3] / 255) * 0.92 * p.alpha); });
    });
    return out;
  };

  it('does not clip a lone 5-star place to white: no channel saturates, the glow stays mint', () => {
    const px = core([{ x: 50, y: 20, sc: 5 }], [50, 20]);
    px.forEach((v) => expect(v).toBeLessThan(255));
    expect(px[1]).toBeGreaterThan(px[0]);
    expect(px[2]).toBeGreaterThan(px[0]);
  });

  it('keeps a dense 5-star core off pure white: red stays well below the clip (it reads aqua, not white)', () => {
    const pts = [-6, -3, 0, 3, 6].flatMap((dx) => [-4, 0, 4].map((dy) => ({ x: 50 + dx, y: 20 + dy, sc: 5 })));
    const px = core(pts, [50, 20]);
    expect(px[0]).toBeLessThan(215);
    expect(px[1]).toBeGreaterThan(px[0]);
  });

  it('paints the bloom as two passes in order (30px at full strength, then a 6px core at 35%), each additive, and restores the alpha', () => {
    const draws = [];
    const ctx = {
      filter: 'none', globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: false,
      save: () => {}, restore: () => {}, clip: () => {}, beginPath: () => {},
      drawImage: (img) => draws.push({ img, filter: ctx.filter, alpha: ctx.globalAlpha, op: ctx.globalCompositeOperation }),
    };
    const f = paint(ctx, 100, 40, [{ x: 50, y: 20, sc: 5 }], {
      radius: 20, grid: 4, bloom: 1, ramp: auroraRampRgb, bloomRGB: AURORA_BLOOM.rgb, bloomFrom: AURORA_BLOOM.from,
      bloomA: AURORA_BLOOM.a, bloomPasses: AURORA_BLOOM.passes,
    });
    expect(draws).toHaveLength(3);
    expect(draws[0].img).toBe(f.canvas);
    expect(draws[1]).toMatchObject({ img: f.bloom, filter: 'blur(30px)', alpha: 0.92, op: 'lighter' });
    expect(draws[2]).toMatchObject({ img: f.bloom, filter: 'blur(6px)', op: 'lighter' });
    expect(draws[2].alpha).toBeCloseTo(0.92 * 0.35, 6);
    expect(ctx.globalAlpha).toBe(0.92);
  });

  it('keeps the single-pass bloom for every host that names no passes (the score heat bloom is unchanged)', () => {
    const draws = [];
    const ctx = {
      filter: 'none', globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: false,
      save: () => {}, restore: () => {}, clip: () => {}, beginPath: () => {},
      drawImage: () => draws.push({ filter: ctx.filter }),
    };
    paint(ctx, 100, 40, [{ x: 50, y: 20, sc: 5 }], { radius: 20, grid: 4, bloom: 1, ramp: auroraRampRgb, bloomRGB: AURORA_BLOOM.rgb });
    expect(draws.map((d) => d.filter)).toEqual(['blur(3px)', `blur(${3 * 2.4}px)`]);
  });

  it('gives a 3.9-star cell no bloom at all (the gate is 4), and a 5-star cell some', () => {
    const lit = (sc) => field([{ x: 50, y: 20, sc }], 100, 40, {
      radius: 20, grid: 1, bloom: 1, ramp: auroraRampRgb, bloomRGB: AURORA_BLOOM.rgb, bloomFrom: AURORA_BLOOM.from, bloomA: AURORA_BLOOM.a,
    });
    const alphaAt = (f) => f.bloomImg.data[(20 * f.cols + 50) * 4 + 3];
    expect(alphaAt(lit(3.9))).toBe(0);
    expect(alphaAt(lit(5))).toBeGreaterThan(0);
  });
});

describe('the cream viewlines (C)', () => {
  const casing = VIEWLINE_CASING;

  it('are cream cores on a #0E141B casing, and no amber survives in the palette', () => {
    expect(VIEWLINE_LIVE).toBe('#EDF2F7');
    expect(VIEWLINE_FORECAST).toBe('#EDF2F7');
    expect(VIEWLINE_THUMB).toBe('#EDF2F7');
    expect(casing).toBe('#0E141B');
  });

  it('clears 3:1 for the casing on the three brightest stops, and the cream core alone fails on the top two', () => {
    STOPS.slice(2).forEach((s) => expect(contrast(casing, s), s).toBeGreaterThanOrEqual(3));
    STOPS.slice(3).forEach((s) => expect(contrast(VIEWLINE_LIVE, s), `cream on ${s}`).toBeLessThan(3));
  });

  it('is carried on the two darkest stops by the cream core itself (the casing is 2.0 and 2.6 there)', () => {
    STOPS.slice(0, 2).forEach((s) => {
      expect(contrast(VIEWLINE_LIVE, s), s).toBeGreaterThanOrEqual(3);
      expect(Math.max(contrast(casing, s), contrast(VIEWLINE_LIVE, s))).toBeGreaterThanOrEqual(3);
    });
  });

  it('puts the core 3:1 clear of its casing', () => {
    expect(contrast(VIEWLINE_LIVE, casing)).toBeGreaterThanOrEqual(3);
  });

  it('leaves no amber value in the viewline or aurora sources', () => {
    const root = resolve(process.cwd(), 'src');
    const files = (dir) => readdirSync(dir).flatMap((n) => {
      const full = join(dir, n);
      return statSync(full).isDirectory() ? files(full) : [full];
    });
    const watched = files(root).filter((f) => /(AuroraViewline|AuroraFieldThumb|auroraRamp)\.[jt]sx?$/.test(f) || f.endsWith(join('utils', 'palette.js')));
    expect(watched.length).toBeGreaterThanOrEqual(4);
    watched.forEach((f) => {
      const text = readFileSync(f, 'utf8');
      // `VIEWLINE_*` must not be amber; palette.js keeps its golden-hour literal for other consumers, which is not a viewline.
      expect(/VIEWLINE_(LIVE|FORECAST|THUMB)\s*=\s*'#(ff9900|f2a94b|e0a542)'/i.test(text), f).toBe(false);
      if (!f.endsWith('palette.js')) expect(/#ff9900|#e0a542|#f2a94b/i.test(text), f).toBe(false);
    });
  });
});

describe('the banner curtain (D)', () => {
  const rule = (sel) => new RegExp(`(?:^|\\})\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(css);
  const body = rule('.wf-aurora-curtain')?.[1] ?? '';
  const raysBody = rule('.wf-aurora-curtain::before')?.[1] ?? '';

  it('finds the curtain rule at all', () => {
    expect(body).toContain('height: 96px');
    expect(body).toContain('z-index: -1');
    // Inside the plate: its own box clips it, and a root shorter than 96px (the 56px strip, Lite included) shrinks it.
    expect(body).toContain('max-height: 100%');
    expect(body).toContain('overflow: hidden');
    expect(body).toContain('pointer-events: none');
    expect(body).toContain('opacity: var(--curtain, 0.5)');
  });

  it('is CSS gradients only: no url(), no image, no inline style', () => {
    expect(body + raysBody).not.toMatch(/url\(/);
    expect(body).toMatch(/radial-gradient/);
    expect(raysBody).toMatch(/repeating-linear-gradient/);
    expect(body).toMatch(/mask-image: linear-gradient/);
  });

  it('drifts only under the breath (a live strong alert), by transform, and is off under reduced motion', () => {
    expect(css).toMatch(/\.wf-aurora-breathe > \.wf-aurora-curtain::before\s*\{\s*animation:\s*curtain-drift 12s linear infinite;\s*\}/);
    expect(css).toMatch(/@keyframes curtain-drift\s*\{\s*from\s*\{\s*transform:\s*translateX\(0\);\s*\}\s*to\s*\{\s*transform:\s*translateX\(26px\);\s*\}\s*\}/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.wf-aurora-breathe > \.wf-aurora-curtain::before\s*\{\s*animation:\s*none;\s*\}\s*\}/);
    expect(css.indexOf('animation: curtain-drift')).toBeLessThan(css.indexOf('.wf-aurora-breathe > .wf-aurora-curtain::before {\n    animation: none'));
    expect(css).not.toMatch(/@keyframes curtain-drift[^}]*background-position/);
  });

  it('keeps the rays one period (26px) wider than the box, so the drift loops seamlessly', () => {
    expect(raysBody).toContain('left: -26px');
    expect(raysBody).toContain('background-size: 26px 100%');
  });

  it('puts the root in its own stacking context, and lifts the two Lite roots to 19 so the door popover keeps its level', () => {
    expect(css).toMatch(/\.wf-aurora-card,\s*\.wf-aurora-strip\s*\{\s*isolation:\s*isolate;\s*\}/);
    expect(css).toMatch(/\.wf-aurora-card--lite,\s*\.wf-aurora-strip--lite\s*\{\s*z-index:\s*19;\s*\}/);
  });

  // The text over the curtain, composited from the shipped CSS: its gradients are parsed, its mask is evaluated and the
  // worst pixel in each text row is found. (Plan: pill 5.08, when-line 5.56, title 13.2.)
  const PLATE = hexToken('surface');
  const layerSpecs = [...body.matchAll(/radial-gradient\((\d+)% (\d+)% at (\d+)% (-?\d+)%, color-mix\(in srgb, var\(--color-([a-z0-9-]+)\) (\d+)%/g)]
    .map((m) => ({ rx: +m[1] / 100, ry: +m[2] / 100, cx: +m[3] / 100, cy: +m[4] / 100, hex: hexToken(m[5]), a: +m[6] / 100 }));
  const stripes = [...raysBody.matchAll(/color-mix\(in srgb, var\(--color-([a-z0-9-]+)\) (\d+)%/g)]
    .map((m) => ({ hex: hexToken(m[1]), a: +m[2] / 100 }));
  const HEIGHT = 96;
  /** The mask at y for a curtain box H tall (96, or the root's own height when it is shorter: `max-height: 100%`). */
  const maskAt = (y, H = HEIGHT) => (y <= 0.45 * H ? 1 - (0.45 * (y / (0.45 * H))) : 0.55 * (1 - (y - 0.45 * H) / (0.55 * H)));
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

  /** The plate with the curtain over it at (x, y) of a W-wide root, a stripe optionally on top; opacity is the severity's. */
  function pixel({ W, H }, x, y, strength, stripe) {
    // Washes, bottom (last) to top, as premultiplied colour + alpha over transparent.
    let P = [0, 0, 0];
    let A = 0;
    [...layerSpecs].reverse().forEach((l) => {
      const t = Math.hypot((x - l.cx * W) / (l.rx * W), (y - l.cy * H) / (l.ry * H));
      const a = t >= 0.72 ? 0 : l.a * (1 - t / 0.72);
      const c = hexRgb(l.hex);
      P = P.map((v, k) => c[k] * a + v * (1 - a));
      A = a + A * (1 - a);
    });
    if (stripe) {
      const c = hexRgb(stripe.hex);
      P = P.map((v, k) => c[k] * stripe.a + v * (1 - stripe.a));
      A = stripe.a + A * (1 - stripe.a);
    }
    const k = maskAt(y, H) * strength;
    const plate = hexRgb(PLATE);
    return hexOfRgb(plate.map((p, i) => Math.round(P[i] * k + p * (1 - A * k))));
  }

  /** A root's width and its curtain's height: 96, or the root's own when it is shorter (`max-height: 100%`). */
  const box = (W, H = HEIGHT) => ({ W, H });

  /** The lowest contrast of `ink` over the worst sampled pixel in a text row. */
  function worst(boxOf, xs, ys, strength, ink) {
    let min = Infinity;
    for (let x = xs[0]; x <= xs[1]; x += 3) {
      for (let y = ys[0]; y <= ys[1]; y += 3) {
        [null, ...stripes].forEach((s) => {
          const bg = pixel(boxOf, x, y, strength, s);
          min = Math.min(min, contrast(ink, bg));
        });
      }
    }
    return min;
  }

  it('parses the five layers it composites', () => {
    expect(layerSpecs).toHaveLength(3);
    expect(stripes).toHaveLength(2);
  });

  it.each([
    ['strong', 1, 'aurora-strong', 'aurora-strong-bright'],
    ['moderate', 0.5, 'aurora', 'aurora-bright'],
  ])('keeps a %s alert\'s text legible over the curtain\'s worst pixel (pill 4.5, when-line 4.5, title 7)', (_n, strength, acc, inkToken) => {
    const W = 700;
    // The pill is a SOLID chip (the accent at 14% over the plate), so the curtain never reaches its text.
    const pillBody = /\.wf-aurora-pill\s*\{([^}]*)\}/.exec(css)[1];
    expect(pillBody).toContain('background: color-mix(in srgb, var(--acc) 14%, var(--color-surface))');
    const pill = contrast(hexToken(inkToken), composite(hexToken(acc), PLATE, 0.14));
    // Rows of the card at 700px: the when-line about y 41 to 57, the title 61 to 96; text starts right of the 96px thumb.
    const when = worst(box(W), [119, 400], [41, 57], strength, hexToken('ink-2'));
    const title = worst(box(W), [119, 680], [61, 96], strength, hexToken('ink'));
    expect(pill).toBeGreaterThanOrEqual(4.5);
    expect(when).toBeGreaterThanOrEqual(4.5);
    expect(title).toBeGreaterThanOrEqual(7);
  });

  it('keeps the strip\'s two lines legible over its half-strength curtain on a 358px phone', () => {
    expect(css).toMatch(/\.wf-aurora-strip > \.wf-aurora-curtain\s*\{\s*opacity:\s*calc\(var\(--curtain, 0\.5\) \* 0\.5\);\s*\}/);
    const W = 358;
    // The curtain shrinks to the 56px strip (`max-height: 100%`), so its washes and mask compress with it.
    expect(worst(box(W, 56), [40, 300], [8, 26], 0.5, hexToken('ink'))).toBeGreaterThanOrEqual(7);
    expect(worst(box(W, 56), [40, 300], [28, 46], 0.5, hexToken('ink-2'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([['strong', 1], ['moderate', 0.5]])('keeps the LITE card\'s text legible (%s): it has no thumbnail, so its words start at x=14', (_n, strength) => {
    const W = 700;
    expect(worst(box(W), [14, 400], [41, 57], strength, hexToken('ink-2'))).toBeGreaterThanOrEqual(4.5);
    expect(worst(box(W), [14, 680], [61, 96], strength, hexToken('ink'))).toBeGreaterThanOrEqual(7);
  });

  it('keeps the LITE strip legible too: a 56px box, words from the left edge to the door', () => {
    expect(worst(box(358, 56), [10, 300], [8, 26], 0.5, hexToken('ink'))).toBeGreaterThanOrEqual(7);
    expect(worst(box(358, 56), [10, 300], [28, 46], 0.5, hexToken('ink-2'))).toBeGreaterThanOrEqual(4.5);
  });

  it('is fully faded by 96px: the mask is transparent at the bottom edge', () => {
    expect(maskAt(HEIGHT)).toBeCloseTo(0, 5);
    expect(maskAt(0)).toBeCloseTo(1, 5);
    expect(tokenValue('surface')).toBe(PLATE);
  });
});

describe('the legend ramp and the window control\'s aurora chip, in both themes (F4c)', () => {
  it('gives the legend\'s aurora bar an edge in light (the pale top end is 1.2:1 on the panel) and a glow in dark', () => {
    const m = /--shadow-legend-aurora:\s*inset 0 0 0 1px color-mix\(in srgb, var\(--color-ink\) (\d+)%, transparent\);/.exec(lightBody);
    expect(m).not.toBeNull();
    const edge = composite(hexToken('ink', 'light'), hexToken('surface', 'light'), Number(m[1]) / 100);
    expect(contrast(edge, hexToken('surface', 'light')), 'ring on the light panel').toBeGreaterThanOrEqual(3);
    // The pale stops alone fail against the light panel; it is the ring that makes the bar findable.
    expect(contrast(STOPS[4], hexToken('surface', 'light'))).toBeLessThan(3);
    // Every stop clears 3:1 against the dark panel except the darkest, which the 1px line and the glow carry.
    expect(css).toMatch(/--shadow-legend-aurora:\s*0 0 10px color-mix\(in srgb, var\(--color-aurora-strong\) 25%, transparent\)/);
    expect(contrast(STOPS[4], hexToken('surface'))).toBeGreaterThanOrEqual(3);
  });

  it.each(['dark', 'light'])('keeps the aurora kind chip\'s text 4.5:1 on its tinted chip, moderate and strong, in %s', (theme) => {
    [['aurora', 'aurora-bright'], ['aurora-strong', 'aurora-strong-bright']].forEach(([fill, ink]) => {
      const surface = hexToken('surface', theme);
      const chip = composite(hexToken(fill, theme), surface, 0.18);
      expect(contrast(hexToken(ink, theme), chip), `${ink} on ${theme} chip`).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe('the light-page aurora ramp marks (F4c review)', () => {
  it('gives the map key ramp (toolbar and phone Layers) the legend bar\'s edge token, and the peek best-of-night dot a rim and a size', () => {
    expect(css).toMatch(/\.wf-map-key-ramp-aurora\s*\{\s*box-shadow:\s*var\(--shadow-legend-aurora\);\s*\}/);
    expect(css).toMatch(/\.wf-map-peek-wr-verdict > i\s*\{\s*width:\s*8px;\s*height:\s*8px;\s*border-radius:\s*50%;\s*\}/);
    const rim = /\.wf-filters-dot,[^{]*\.wf-map-peek-wr-verdict > i\s*\{\s*box-shadow:\s*inset 0 0 0 1px var\(--color-mark-rim\);\s*\}/;
    expect(css).toMatch(rim);
  });

  it('keeps the rim\'s own edge on the light panel at 3:1 or better against a 5-star dot', () => {
    expect(contrast(hexToken('mark-rim', 'light'), hexToken('surface', 'light'))).toBeGreaterThanOrEqual(3);
  });
});
