import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  HEAT_SEA, HEAT_PLATE, AURORA_RAMP_STOPS, AURORA_STRONG, AURORA_MODERATE, VIEWLINE_LIVE, VIEWLINE_THUMB,
  LIGHT_RULE_COLOURS, LIGHT_GOLDEN, HEAT_STAND_FILL, HEAT_STAND_HATCH_INK,
  HEAT_COAST_STROKE, HEAT_HATCH_INK, HEAT_OUTLINE_INK, mapCoastStroke, MAP_RING_STROKE, LIGHT_RULE_DIM,
  AURORA_RAMP_GRADIENT,
} from '../utils/palette.js';

/**
 * Fell F2c: `utils/palette.js` holds the colours a canvas, a Leaflet layer or a CSS gradient string must paint with,
 * and a few of them are byte copies of a token in `index.css`. A canvas takes no CSS, so the copy is real; this file
 * reads the stylesheet as text (jsdom resolves no `var()`) and fails when a token is retuned and its copy is not.
 */
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

const token = (name) => {
  const match = new RegExp(`--color-${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`).exec(css);
  if (!match) throw new Error(`--color-${name} is not declared as a hex literal in index.css`);
  return match[1].toUpperCase();
};
const hex = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
const rgbaToHex = (text) => {
  const [r, g, b] = text.match(/rgba?\(([^)]*)\)/)[1].split(',').map((n) => Number(n.trim()));
  return hex([r, g, b]);
};

describe('palette.js copies of tokens', () => {
  it('keeps the heat field\'s sea equal to --color-heat-sea, and the thumbnail plate and coast to their F3a slates', () => {
    expect(HEAT_SEA.toUpperCase()).toBe(token('heat-sea'));
    // Land #1C2631 and coast #3A4A5C (Fell F3a): chosen so the ramp's 1 to 2.2 stops still read on the plate.
    expect(HEAT_PLATE.toUpperCase()).toBe('#1C2631');
    expect(HEAT_COAST_STROKE.toUpperCase()).toBe('#3A4A5C');
  });

  it('keeps the aurora ramp\'s last two stops equal to the aurora tokens, and its first three equal to the ramp tokens', () => {
    const stops = AURORA_RAMP_STOPS.map(([, rgb]) => hex(rgb));
    expect(stops).toEqual([
      token('aurora-ramp-1'), token('aurora-ramp-2'), token('aurora-ramp-3'), token('aurora'), token('aurora-strong'),
    ]);
  });

  it('keeps the aurora banner\'s accent and ink equal to the aurora tokens', () => {
    expect(AURORA_STRONG.acc.toUpperCase()).toBe(token('aurora-strong'));
    expect(AURORA_STRONG.ink.toUpperCase()).toBe(token('aurora-strong-bright'));
    expect(AURORA_MODERATE.acc.toUpperCase()).toBe(token('aurora'));
    expect(AURORA_MODERATE.ink.toUpperCase()).toBe(token('aurora-bright'));
  });

  it('keeps the viewline and golden-hour colours equal to the tokens they name', () => {
    expect(VIEWLINE_LIVE.toUpperCase()).toBe(token('ink'));
    // Fell F4c: the thumbnail's dashed line is cream too (amber is reserved for "worth going").
    expect(VIEWLINE_THUMB.toUpperCase()).toBe(token('ink'));
    // A literal on purpose (palette.js): no token carries the masthead's golden-hour amber until F5.
    expect(LIGHT_GOLDEN.toUpperCase()).toBe('#E0A542');
    expect(LIGHT_RULE_COLOURS.SUNRISE.toUpperCase()).toBe(token('sun'));
  });

  it('keeps the stand-down veil and hatch equal to the hatch-plate and standdown-ink-2 tokens', () => {
    expect(rgbaToHex(HEAT_STAND_FILL)).toBe(token('hatch-plate'));
    expect(rgbaToHex(HEAT_STAND_HATCH_INK)).toBe(token('standdown-ink-2'));
  });
});

describe('palette.js strokes and gradients that copy a token', () => {
  const alphaOf = (text) => Number(text.match(/rgba?\(([^)]*)\)/)[1].split(',')[3]);

  it('draws the hatch and outline in --color-ink at their alphas', () => {
    for (const [value, alpha] of [[HEAT_HATCH_INK, 0.18], [HEAT_OUTLINE_INK, 0.85]]) {
      expect(rgbaToHex(value)).toBe(token('ink'));
      expect(alphaOf(value)).toBeCloseTo(alpha, 5);
    }
    expect(rgbaToHex(mapCoastStroke(0.5))).toBe(token('ink'));
    expect(alphaOf(mapCoastStroke(0.5))).toBeCloseTo(0.5, 5);
  });

  it('draws the home rings in --color-home at .42', () => {
    expect(rgbaToHex(MAP_RING_STROKE)).toBe(token('home'));
    expect(alphaOf(MAP_RING_STROKE)).toBeCloseTo(0.42, 5);
  });

  it('draws the dim light rule in --color-edge', () => {
    const channels = [...LIGHT_RULE_DIM.matchAll(/rgba\((\d+),(\d+),(\d+),/g)].map((m) => hex([+m[1], +m[2], +m[3]]));
    expect(channels).toEqual([token('edge'), token('edge')]);
  });

  it('writes the aurora ramp gradient from AURORA_RAMP_STOPS', () => {
    const stops = AURORA_RAMP_STOPS.map(([, rgb]) => hex(rgb));
    const written = [...AURORA_RAMP_GRADIENT.matchAll(/#([0-9A-Fa-f]{6})/g)].map((m) => `#${m[1].toUpperCase()}`);
    expect(written).toEqual(stops);
  });
});

describe('the literal-role tokens', () => {
  it.each([
    ['shade', '#000000'], ['wash', '#FFFFFF'],
    ['wx-temperature', '#EF4444'], ['wx-wind', '#60A5FA'], ['wx-rain', '#38BDF8'],
  ])('declares --color-%s as %s', (name, value) => {
    expect(token(name)).toBe(value);
  });

  it.each([
    ['sonnet-55', 'oklch(0.74 0.14 340)'], ['haiku', 'oklch(0.72 0.11 250)'], ['haiku-55', 'oklch(0.8 0.1 200)'],
    ['sonnet', 'oklch(0.72 0.12 300)'], ['sonnet-et', 'oklch(0.78 0.13 150)'], ['opus', 'oklch(0.82 0.12 85)'],
    ['opus-et', 'oklch(0.8 0.12 55)'], ['other', 'oklch(0.7 0.02 70)'],
  ])('declares the Sky Eval model colour --color-model-%s as %s', (name, value) => {
    expect(css).toContain(`--color-model-${name}: ${value};`);
  });
});
