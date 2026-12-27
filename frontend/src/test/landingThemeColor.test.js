import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LANDING, walk } from './landingCss.js';
import { THEME_COLOR_META } from '../utils/palette.js';

/**
 * Every real page of the site carries the theme-color media pair (Fell plan amendment 3): the dark ground for a dark browser,
 * the light ground for a light one. The guide's redirect stubs (a meta refresh or noindex, no stylesheet) are skipped, detected
 * structurally rather than by name.
 */
const pages = walk(LANDING).filter((f) => f.endsWith('.html')).map((f) => ({ f, html: readFileSync(f, 'utf8') }));
const isStub = (html) => /<meta http-equiv="refresh"/i.test(html) || !/photocast\.css/.test(html);

describe('landing theme-color', () => {
  it('finds the pages and the stubs', () => {
    expect(pages.filter((p) => !isStub(p.html)).length).toBeGreaterThan(15);
    expect(pages.filter((p) => isStub(p.html)).length).toBeGreaterThan(0);
  });

  it('puts the dark and light pair on every styled page', () => {
    const wanted = [
      `<meta name="theme-color" content="${THEME_COLOR_META.dark}" media="(prefers-color-scheme: dark)">`,
      `<meta name="theme-color" content="${THEME_COLOR_META.light}" media="(prefers-color-scheme: light)">`,
    ];
    const offenders = pages.filter((p) => !isStub(p.html)).filter((p) => !wanted.every((w) => p.html.includes(w)) || (p.html.match(/name="theme-color"/g) ?? []).length !== 2);
    expect(offenders.map((p) => p.f)).toEqual([]);
  });
});
