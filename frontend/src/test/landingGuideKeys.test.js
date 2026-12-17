import { describe, it, expect } from 'vitest';
import { declarations, parseRules, readLanding, siteTokens } from './landingCss.js';
import { AURORA_RAMP_STOPS, STOPS_DARK, STOPS_LIGHT } from '../utils/palette.js';
import { hexToken } from './themeCss.js';

/**
 * The guide's colour keys follow the app, in both themes (Fell F6, docs/engineering/fell-restyle-plan.md amendment 2): `.ramp` draws
 * `palette.js`'s dark stops, and its light stops under `prefers-color-scheme: light`; `.ramp-night` draws the aurora ramp (one
 * ramp, in both themes, as in the app); `.sw-tide` and the example verdict chips read the app's per-theme tokens. So the guide
 * cannot drift from the app. Reads `landing/guide/guide.css` and `landing/photocast.css` from disk.
 */
const rules = parseRules(readLanding('guide/guide.css'));
const hex2 = (n) => n.toString(16).padStart(2, '0');
const toHex = ([r, g, b]) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase();

/** The rule for a selector in the base sheet or the light query (a later rule of the same selector wins). */
function rule(selector, light) {
  const hits = rules.filter((r) => r.selector === selector && r.light === light);
  if (!hits.length) throw new Error(`no ${light ? 'light ' : ''}rule for ${selector}`);
  return declarations(hits[hits.length - 1].body);
}

/** The colour stops of a `linear-gradient(90deg, ...)` as [{hex, pct|null}]. */
function stops(gradient) {
  const inner = /^linear-gradient\(90deg,(.*)\)$/.exec(gradient.replace(/\s+/g, ''))?.[1];
  if (!inner) throw new Error(`not a 90deg gradient: ${gradient}`);
  return [...inner.matchAll(/(#[0-9A-Fa-f]{6})([\d.]+%)?/g)].map((m) => ({ hex: m[1].toUpperCase(), pct: m[2] ? Number.parseFloat(m[2]) : null }));
}

/** The ramp's stops as the guide must draw them: the app's hex, at (score - 1) / 4 of the width. */
const expectedStops = (list) => list.map(({ score, hex }) => ({ hex, pct: ((score - 1) / 4) * 100 }));

describe('.ramp (the score key)', () => {
  it('draws the app\'s dark stops, at the app\'s positions, by default', () => {
    const got = stops(rule('.ramp', false).get('background'));
    expect(got.map((s) => s.hex)).toEqual(STOPS_DARK.map((s) => s.hex));
    got.forEach((s, i) => expect(s.pct ?? 0, s.hex).toBeCloseTo(expectedStops(STOPS_DARK)[i].pct, 5));
  });

  it('draws the app\'s light stops, at the app\'s positions, under prefers-color-scheme: light', () => {
    const got = stops(rule('.ramp', true).get('background'));
    expect(got.map((s) => s.hex)).toEqual(STOPS_LIGHT.map((s) => s.hex));
    got.forEach((s, i) => expect(s.pct ?? 0, s.hex).toBeCloseTo(expectedStops(STOPS_LIGHT)[i].pct, 5));
  });

  it('keeps a hairline on the pale light ramp so its first stop reads on the page', () => {
    expect(rule('.ramp', true).get('box-shadow')).toContain('inset');
  });
});

describe('.ramp-night (the aurora key)', () => {
  const night = stops(rule('.ramp.ramp-night', false).get('background'));

  it('draws the app\'s five aurora stops, evenly spaced, in both themes (the app has one aurora ramp)', () => {
    expect(night.map((s) => s.hex)).toEqual(AURORA_RAMP_STOPS.map(([, rgb]) => toHex(rgb)));
    night.forEach((s, i) => {
      if (s.pct !== null) expect(s.pct).toBeCloseTo((i / (night.length - 1)) * 100, 5);
    });
  });

  it('is not repainted in light (only given a hairline for its pale end)', () => {
    const light = rule('.ramp.ramp-night', true);
    expect(light.has('background')).toBe(false);
    expect(light.get('box-shadow')).toContain('inset');
  });
});

describe('the site tokens that mirror the app', () => {
  it.each(['dark', 'light'])('the tide swatch and the verdict and heat tokens equal the app\'s (%s)', (theme) => {
    const t = siteTokens(theme);
    expect(rule('.sw-tide', false).get('background')).toBe('var(--tide)');
    expect(t.get('--tide').toUpperCase()).toBe(hexToken('tide', theme));
    ['verdict-4', 'verdict-5', 'heat-4', 'heat-5'].forEach((name) => {
      expect(t.get(`--${name}`).toUpperCase(), name).toBe(hexToken(name, theme));
    });
  });

  it('the light tide swatch is #0B6F93', () => {
    expect(siteTokens('light').get('--tide').toUpperCase()).toBe('#0B6F93');
  });

  it('draws the three example chips as the app does: Worth it verdict-5 on heat-5, Maybe verdict-4 on heat-4, Poor ink-3 on the hatch', () => {
    expect(rule('.v.go', false).get('color')).toBe('var(--verdict-5)');
    expect(rule('.v.go', false).get('background')).toBe('var(--wash-5)');
    expect(rule('.v.maybe', false).get('color')).toBe('var(--verdict-4)');
    expect(rule('.v.maybe', false).get('background')).toBe('var(--wash-4)');
    expect(rule('.v.poor', false).get('color')).toBe('var(--ink-3)');
    expect(rule('.v.poor', false).get('background')).toContain('var(--hatch)');
    const t = siteTokens('dark');
    expect(t.get('--wash-5')).toContain('var(--heat-5)');
    expect(t.get('--wash-4')).toContain('var(--heat-4)');
  });
});
