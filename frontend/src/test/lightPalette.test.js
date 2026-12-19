import { describe, it, expect } from 'vitest';
import { contrast, deltaE76, VISIONS } from './colourContrast.js';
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

  it('paints the thumbnail land one step LIGHTER than the sea (as the live map\'s land is), so the low stops read against it', () => {
    // Was a darker plate (#B9C5D2, 1.2:1) until 2026-12-19, which swallowed the 1 and 2 star fills; the coastline stroke now carries the edge.
    expect(contrast(light.heat.plate, light.heat.sea)).toBeGreaterThan(1.1);
    expect(contrast(rampFor('light').hex(5), light.heat.plate)).toBeGreaterThanOrEqual(3);
  });
});

describe('the masthead sun glyphs read against the light page', () => {
  it('draws them in --color-sun, a graphic (3:1) on the page and the surface', () => {
    expect(contrast(token('sun'), token('bg'))).toBeGreaterThanOrEqual(3);
    expect(contrast(token('sun'), token('surface'))).toBeGreaterThanOrEqual(3);
  });
});

// --- The topic swatches: graphics on the light surfaces, and the colour-blind separation the dark set keeps. ---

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
