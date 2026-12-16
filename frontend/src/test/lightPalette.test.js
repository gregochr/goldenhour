import { describe, it, expect } from 'vitest';
import { contrast } from './colourContrast.js';
import { hexToken } from './themeCss.js';
import { paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';

/**
 * The light twin of the JS palette (Fell F4b): the values a canvas, a Leaflet layer or a gradient string paints with, which
 * cannot read a CSS token. Each is held to the token it copies, and the swatches to the colour-blind separation the dark ones
 * already keep. The CSS tokens' own contrast is `tokenContrast.test.js`.
 */
const light = paletteFor('light');
const dark = paletteFor('dark');
const token = (name) => hexToken(name, 'light');

describe('the light palette copies its tokens', () => {
  it('names the same keys as the dark one, and blooms in subtractive ink (D6 revised)', () => {
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
    expect(Object.keys(light.heat).sort()).toEqual(Object.keys(dark.heat).sort());
    expect(light.bloom).toEqual([163, 58, 23]);
    expect(light.bloomComposite).toBe('multiply');
    expect(dark.bloomComposite).toBe('lighter');
  });

  it.each([
    ['heat.sea', () => light.heat.sea, 'heat-sea'],
    ['topicBigSeas', () => light.topicBigSeas, 'tide-light'],
    ['lightGolden', () => light.lightGolden, 'accent'],
    ['lightRuleColours.SUNRISE', () => light.lightRuleColours.SUNRISE, 'sun'],
    ['lightRuleColours.SUNSET', () => light.lightRuleColours.SUNSET, 'sun'],
    ['lightRuleColours.SOLAR_NOON', () => light.lightRuleColours.SOLAR_NOON, 'ink'],
    ['lightRuleColours.GOLDEN_MORNING_END', () => light.lightRuleColours.GOLDEN_MORNING_END, 'accent'],
  ])('%s equals --color-%s', (_label, value, name) => {
    expect(value().toUpperCase()).toBe(token(name));
  });

  it('draws the coastline in the page ink at the asked alpha, and the ring in the home blue', () => {
    expect(light.mapCoastStroke(0.5)).toBe('rgba(19,32,48,0.500)');
    expect(light.mapRingStroke).toBe('rgba(63,101,146,.5)');
    expect(token('home')).toBe('#3F6592');
  });

  it('keeps the aurora viewline cream (an aurora window is always a night island), and the hatch ink dark', () => {
    expect(light.viewlineLive).toBe(dark.viewlineLive);
    expect(light.heat.hatchInk).toBe('rgba(19, 32, 48,.18)');
    expect(light.heat.outlineInk).toBe('rgba(19, 32, 48,.85)');
  });

  it('paints the thumbnail land one step darker than the sea, so the 1★ fill reads against it', () => {
    expect(contrast(light.heat.plate, light.heat.sea)).toBeGreaterThan(1.2);
    expect(contrast(rampFor('light').hex(5), light.heat.plate)).toBeGreaterThanOrEqual(3);
  });
});

describe('the light masthead rule reads against the light page', () => {
  it('has the night colours paler than the page ink, and the noon the ink', () => {
    const rule = light.lightRuleColours;
    expect(contrast(rule.NIGHT_START, token('bg'))).toBeLessThan(2);
    expect(contrast(rule.SOLAR_NOON, token('bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rule.SUNRISE, token('bg'))).toBeGreaterThanOrEqual(4.5);
  });
});

// --- The topic swatches: graphics on the light surfaces, and the colour-blind separation the dark set keeps. ---
const toLinear = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const hexToLinear = (hex) => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16)));
// Machado 2009 (severity 1.0) matrices, applied in linear RGB (the same as `topicPalette.test.js`).
const VISIONS = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
const toLab = (hex, matrix) => {
  const lin = hexToLinear(hex);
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

describe('the light topic swatches', () => {
  const swatches = light.topicSwatch;

  it.each(Object.entries(swatches))('%s (%s) is a graphic on the light surface and chip (3:1)', (type, hex) => {
    expect(contrast(hex, token('surface')), `${type} on surface`).toBeGreaterThanOrEqual(3);
    expect(contrast(hex, token('chip')), `${type} on chip`).toBeGreaterThanOrEqual(3);
  });

  it.each(['FROST_MIST', 'SEA_MIST'])('%s stays at least 10 delta-E from every other swatch under all three visions', (type) => {
    for (const [other, hex] of Object.entries(swatches)) {
      if (other === type || hex === swatches[type]) continue;
      for (const [vision, matrix] of Object.entries(VISIONS)) {
        expect(deltaE76(swatches[type], hex, matrix), `${type} vs ${other} ${vision}`).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('keeps SEA_MIST apart from the tide teal, Big seas and dawn blue under deuteranopia and protanopia', () => {
    for (const hex of [light.topicBigSeas, swatches.MIST, swatches.KING_TIDE, token('dawn')]) {
      for (const [vision, matrix] of Object.entries(VISIONS)) {
        expect(deltaE76(swatches.SEA_MIST, hex, matrix), `SEA_MIST vs ${hex} ${vision}`).toBeGreaterThanOrEqual(10);
      }
    }
  });
});
