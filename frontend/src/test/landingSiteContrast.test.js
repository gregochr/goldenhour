import { describe, it, expect } from 'vitest';
import { composite, contrast } from './colourContrast.js';
import { siteTokens } from './landingCss.js';

/**
 * The public site's contrast, per theme (Fell F6, docs/engineering/fell-restyle-plan.md amendment 7): text at least 4.5:1, focus
 * and UI boundaries at least 3:1, with every colour read from `landing/photocast.css` itself (as `tokenContrast.test.js` does for
 * the app), so a retuned site token that loses contrast fails here rather than in a screenshot. Dark is the default; light is the
 * `prefers-color-scheme: light` override.
 */
const THEMES = ['dark', 'light'];
const SURFACES = ['bg', 'panel', 'surface', 'chip'];

/** A token as #RRGGBB (throws for anything else). */
function hex(tokens, name) {
  const value = tokens.get(`--${name}`);
  if (!/^#[0-9A-Fa-f]{6}$/.test(value ?? '')) throw new Error(`--${name} is not a hex literal: ${value}`);
  return value.toUpperCase();
}

/** `rgba(r,g,b,a)` as {hex, alpha}. */
function rgba(text) {
  const m = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(text ?? '');
  if (!m) throw new Error(`not an rgba literal: ${text}`);
  const h = [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();
  return { hex: `#${h}`, alpha: Number(m[4]) };
}

/** `color-mix(in srgb, var(--X) N%, transparent)` as the #RRGGBB it shows as over {@code backdrop}. */
function mixOver(tokens, text, backdrop) {
  const m = /^color-mix\(in srgb,\s*var\(--([a-z0-9-]+)\)\s+([\d.]+)%,\s*transparent\)$/.exec(text ?? '');
  if (!m) throw new Error(`not a color-mix over transparent: ${text}`);
  return composite(hex(tokens, m[1]), backdrop, Number(m[2]) / 100);
}

describe.each(THEMES)('the site tokens (%s)', (theme) => {
  const t = siteTokens(theme);
  const h = (name) => hex(t, name);

  it('reads the Fell surfaces from photocast.css', () => {
    const want = theme === 'dark'
      ? { bg: '#0E141B', panel: '#121A22', surface: '#172029', chip: '#1F2A36' }
      : { bg: '#F2F5F8', panel: '#E9EEF3', surface: '#FFFFFF', chip: '#E5EAF0' };
    SURFACES.forEach((name) => expect(h(name)).toBe(want[name]));
  });

  it.each(['ink', 'ink-2', 'ink-3', 'danger', 'tide', 'yours'])('%s text clears 4.5:1 on bg, panel, surface and chip', (name) => {
    SURFACES.forEach((s) => expect(contrast(h(name), h(s)), `${name} on ${s}`).toBeGreaterThanOrEqual(4.5));
  });

  it('the focus ring clears 3:1 on every surface', () => {
    SURFACES.forEach((s) => expect(contrast(h('focus'), h(s)), `focus on ${s}`).toBeGreaterThanOrEqual(3));
  });

  it('the search field border (a UI boundary) clears 3:1 on the field and on the page', () => {
    ['bg', 'surface'].forEach((s) => expect(contrast(h('edge'), h(s)), `edge on ${s}`).toBeGreaterThanOrEqual(3));
  });

  it('the primary button text clears 4.5:1 on its fill and its hover fill', () => {
    expect(contrast(h('on-ink'), h('on'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(h('on-ink'), h('on-hover'))).toBeGreaterThanOrEqual(4.5);
  });

  it('ink reads on the secondary button, its hover and the contents chips (chip, line-2)', () => {
    ['chip', 'line-2'].forEach((s) => expect(contrast(h('ink'), h(s)), `ink on ${s}`).toBeGreaterThanOrEqual(4.5));
  });

  it('the example verdict chips clear 4.5:1 on the grounds they sit on (page and table cell)', () => {
    for (const ground of ['bg', 'surface']) {
      const base = h(ground);
      expect(contrast(h('verdict-5'), mixOver(t, t.get('--wash-5') ?? '', base)), `worth it on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(h('verdict-4'), mixOver(t, t.get('--wash-4') ?? '', base)), `maybe on ${ground}`).toBeGreaterThanOrEqual(4.5);
      const { hex: ink, alpha } = rgba(t.get('--hatch'));
      const stripe = composite(ink, base, alpha);
      [base, stripe].forEach((under) => expect(contrast(h('ink-3'), under), `poor on ${ground} (${under})`).toBeGreaterThanOrEqual(4.5));
    }
  });

  it('the legal warning label (danger) clears 4.5:1 on its tinted box', () => {
    for (const ground of ['bg', 'panel', 'surface']) {
      const box = composite(h('danger'), h(ground), 0.09);
      expect(contrast(h('danger'), box), `danger on a warn box over ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(h('ink'), box)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
