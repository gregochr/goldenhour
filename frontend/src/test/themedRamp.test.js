import { describe, it, expect } from 'vitest';
import {
  RAMPS, RAMP_MAX, RAMP_MIN, buildRamp, rampFor,
} from '../utils/scoreRamp.js';
import {
  AURORA_BANNER, BANNER_PALETTE, PALETTE, STOPS_DARK, STOPS_LIGHT, THEME_COLOR_META, paletteFor,
} from '../utils/palette.js';
import { lab } from './colourDelta.js';

/** WCAG relative luminance of '#rrggbb'. */
function lum(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
/** The better of black and white text on a fill. */
const bestText = (hex) => Math.max(ratio(hex, '#000000'), ratio(hex, '#FFFFFF'));
/** HSL saturation (0 to 1) and hue (degrees) of '#rrggbb'. */
function hsl(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { s: 0, h: 0 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { s, h: (h * 60 + 360) % 360 };
}

describe('D3: the light ramp table (docs/design/fell-restyle/DECISIONS.md)', () => {
  it('pins the eight light stops, on the dark stops\' scores', () => {
    expect(STOPS_LIGHT).toEqual([
      { score: 1, hex: '#B3C3D5' },
      { score: 2.2, hex: '#9DB0C5' },
      { score: 2.8, hex: '#8799B1' },
      { score: 3, hex: '#EDB54E' },
      { score: 3.2, hex: '#EFA340' },
      { score: 3.9, hex: '#EC7322' },
      { score: 4.3, hex: '#DE561A' },
      { score: 5, hex: '#C43E10' },
    ]);
    expect(STOPS_LIGHT.map((s) => s.score)).toEqual(STOPS_DARK.map((s) => s.score));
  });

  it('falls in luminance from 1 to 5 (the best is the deepest colour) where dark rises', () => {
    const light = STOPS_LIGHT.map((s) => lum(s.hex));
    const dark = STOPS_DARK.map((s) => lum(s.hex));
    // The cool low stops (1 to 2.8) fall among themselves and the warm stops (3 up) fall to 5; the low stops are NOT
    // held lighter than 3 stars, because they must stay visible over the land (heatFieldLocalPeak.test.js).
    light.slice(1, 3).forEach((v, i) => expect(v).toBeLessThan(light[i]));
    light.slice(4).forEach((v, i) => expect(v).toBeLessThan(light[i + 3]));
    dark.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(dark[i]));
    expect(light[0]).toBeCloseTo(0.53, 1);
    expect(light[7]).toBeCloseTo(0.152, 2);
  });

  it.each(STOPS_LIGHT.map((s) => [s.score, s.hex]))('takes black or white text at 4.5:1 or better at %s (%s)', (score, hex) => {
    expect(bestText(hex)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps every stop below 3 cool (3 is the first warm stop, the 3★ warm amendment): low saturation, or a hue outside the warm band', () => {
    STOPS_LIGHT.filter((s) => s.score < 3).forEach(({ hex }) => {
      const { s, h } = hsl(hex);
      expect(s <= 0.15 || h < 15 || h > 60, hex).toBe(true);
    });
  });
});

describe('rampFor', () => {
  it('serves the dark ramp byte for byte: every stop, the interpolation, and the gradient', () => {
    const ramp = rampFor('dark');
    STOPS_DARK.forEach((stop) => expect(ramp.hex(stop.score)).toBe(stop.hex));
    expect(ramp.rgb(1.6)).toEqual([48, 66, 85]);
    expect(ramp.gradientCss).toBe(
      'linear-gradient(90deg, #2B3A4B 0.0%, #34495F 30.0%, #4F6177 45.0%, #C4883A 50.0%, #CF8C36 55.0%, '
      + '#FF9F40 72.5%, #FFB650 82.5%, #FFD27A 100.0%)',
    );
    expect([ramp.min, ramp.max]).toEqual([1, 5]);
  });

  it('hands back one frozen object per theme, the same every call, so it is safe in a dependency list', () => {
    expect(rampFor('dark')).toBe(rampFor('dark'));
    expect(Object.isFrozen(rampFor('dark'))).toBe(true);
    expect(RAMPS.dark).toBe(rampFor('dark'));
  });

  it('serves the light ramp for light, and dark for a theme it does not know', () => {
    expect(rampFor('light')).toBe(RAMPS.light);
    expect(rampFor('light').hex(5)).toBe('#C43E10');
    expect(rampFor('mauve-theme')).toBe(RAMPS.dark);
  });

  it('builds the light ramp from STOPS_LIGHT', () => {
    expect(RAMPS.light).not.toBe(RAMPS.dark);
    expect(RAMPS.light.hex(1)).toBe('#B3C3D5');
    expect(RAMPS.light.hex(5)).toBe('#C43E10');
    expect(RAMPS.light.hex(3.9)).toBe('#EC7322');
    expect(RAMPS.light.gradientCss).toContain('#B3C3D5 0.0%');
    expect(RAMPS.light.gradientCss).toContain('#C43E10 100.0%');
  });

  it('keeps RAMP_MIN and RAMP_MAX theme-invariant: both lists span 1 to 5', () => {
    expect([RAMP_MIN, RAMP_MAX]).toEqual([1, 5]);
    expect([RAMPS.dark.min, RAMPS.dark.max, RAMPS.light.min, RAMPS.light.max]).toEqual([1, 5, 1, 5]);
  });

  it('treats a non-finite score as the bottom of either ramp, never the top', () => {
    expect(RAMPS.light.hex(NaN)).toBe('#B3C3D5');
    expect(buildRamp(STOPS_DARK).hex(undefined)).toBe('#2B3A4B');
  });

  it('has the old per-call exports gone, with no shim left behind', async () => {
    const mod = await import('../utils/scoreRamp.js');
    ['rampHex', 'rampRgb', 'rampGradientCss'].forEach((name) => expect(mod[name]).toBeUndefined());
  });
});

describe('paletteFor', () => {
  it('hands back one frozen object per theme, deeply, the same every call', () => {
    const palette = paletteFor('dark');
    expect(paletteFor('dark')).toBe(palette);
    expect(Object.isFrozen(palette)).toBe(true);
    expect(Object.isFrozen(palette.heat)).toBe(true);
    expect(Object.isFrozen(palette.topicSwatch)).toBe(true);
    expect(Object.isFrozen(palette.bloom)).toBe(true);
  });

  it('serves the light palette for light: frozen, a different object, the same keys', () => {
    expect(paletteFor('light')).toBe(PALETTE.light);
    expect(paletteFor('light')).not.toBe(paletteFor('dark'));
    expect(Object.isFrozen(paletteFor('light').heat)).toBe(true);
    expect(Object.keys(paletteFor('light')).sort()).toEqual(Object.keys(paletteFor('dark')).sort());
    expect(Object.keys(paletteFor('light').topicSwatch).sort()).toEqual(Object.keys(paletteFor('dark').topicSwatch).sort());
    expect(paletteFor('mauve-theme')).toBe(PALETTE.dark);
  });

  it('carries the dark values the painters used to import by name', () => {
    const dark = paletteFor('dark');
    expect(dark.heat).toEqual({
      sea: '#0B1016',
      plate: '#1C2631',
      coastStroke: '#3A4A5C',
      hatchInk: 'rgba(237, 242, 247,.18)',
      standFill: 'rgba(16,15,19,.66)',
      standHatchInk: 'rgba(184,197,220,.5)',
      veilFill: 'rgba(156,158,160,.18)',
      outlineInk: 'rgba(237, 242, 247,.85)',
    });
    expect(dark.mapCoastStroke(0.5)).toBe('rgba(237,242,247,0.500)');
    expect(dark.mapRingStroke).toBe('rgba(168, 188, 216,.42)');
    expect(dark.viewlineLive).toBe('#EDF2F7');
    expect(dark.viewlineThumb).toBe('#EDF2F7');
    expect(dark.topicBigSeas).toBe('#92D6EC');
    expect(dark.topicFallback).toBe('#9CA3AF');
  });

  it('blooms in both themes (D6 revised): an additive ember in dark, a subtractive ink bloom in light', () => {
    expect(PALETTE.dark.bloom).toEqual([255, 138, 66]);
    expect(PALETTE.dark.bloomComposite).toBe('lighter');
    expect(PALETTE.light.bloom).toEqual([196, 62, 16]);
    expect(PALETTE.light.bloomComposite).toBe('multiply');
  });

  it('keeps the aurora banner theme-invariant: its own group, and a dark-island palette in both themes', () => {
    expect(BANNER_PALETTE).toBe(PALETTE.dark);
    expect(AURORA_BANNER.strong).toEqual({ acc: '#C2FFEC', ink: '#A8FFC4' });
    expect(AURORA_BANNER.moderate).toEqual({ acc: '#23E3B2', ink: '#8CE6B6' });
  });

  it('names the theme-color meta per theme, dark on today\'s background', () => {
    expect(THEME_COLOR_META).toEqual({ dark: '#0E141B', light: '#F2F5F8' });
  });
});

describe('the warm stops are saturated (heat ramp blend, owner 2026-12-21)', () => {
  /** CIELAB chroma of '#rrggbb'. */
  const chroma = (hex) => {
    const [, a, b] = lab(hex);
    return Math.hypot(a, b);
  };

  it.each([['dark', STOPS_DARK], ['light', STOPS_LIGHT]])('every %s stop from 3 stars up has CIELAB chroma of 45 or more', (_theme, stops) => {
    const warm = stops.filter((st) => st.score >= 3);
    expect(warm).toHaveLength(5);
    warm.forEach((st) => expect(chroma(st.hex)).toBeGreaterThanOrEqual(45));
  });

  it('measures chroma on a known pair, so the guard cannot pass vacuously', () => {
    expect(chroma('#D2A06A')).toBeLessThan(45);
    expect(chroma('#A33A17')).toBeLessThan(60);
  });
});
