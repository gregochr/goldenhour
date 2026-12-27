import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The colour tables the canvas and SVG layers read, which CSS variables cannot reach. What breaks if these fail: a
 * theme draws the map with a colour missing (black or nothing), the browser chrome keeps the wrong colour, or a
 * layer can rewrite the shared palette for every other layer. The tables are module constants, so the module is
 * imported afresh for each test: imported once for the file, Stryker cannot say which test reaches them.
 */

let palette;

beforeEach(async () => {
  vi.resetModules();
  palette = await import('../utils/palette.js');
});

const HEAT_KEYS = [
  'sea', 'plate', 'coastStroke', 'hatchInk', 'standFill', 'standHatchInk', 'veilFill', 'outlineInk',
];

describe('the themed palette', () => {
  it.each(['dark', 'light'])('gives the %s heat field every colour it paints with', (theme) => {
    const { heat } = palette.PALETTE[theme];

    expect(Object.keys(heat)).toEqual(HEAT_KEYS);
  });

  it('gives the light theme its own ink bloom, coast line and topic swatches', () => {
    const { light } = palette.PALETTE;

    expect(light.bloom).toEqual([196, 62, 16]);
    expect(light.mapCoastStroke(0.5)).toBe('rgba(19,32,48,0.500)');
    expect(Object.keys(light.topicSwatch)).toEqual(Object.keys(palette.TOPIC_SWATCH));
  });

  it('gives the dark theme the ember bloom', () => {
    expect(palette.PALETTE.dark.bloom).toEqual([255, 138, 66]);
    expect(palette.HEAT_BLOOM_RGB).toEqual([255, 138, 66]);
  });

  it.each(['dark', 'light'])('freezes the %s set all the way down, so no layer can repaint another', (theme) => {
    const set = palette.PALETTE[theme];

    expect(Object.isFrozen(set)).toBe(true);
    expect(Object.isFrozen(set.heat)).toBe(true);
    expect(Object.isFrozen(set.bloom)).toBe(true);
    expect(Object.isFrozen(set.topicSwatch)).toBe(true);
  });

  it('names the browser chrome colour of each theme', () => {
    expect(palette.THEME_COLOR_META).toEqual({ dark: '#0E141B', light: '#F2F5F8' });
  });
});
