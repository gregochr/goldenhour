import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import crypto from 'node:crypto';
import { APPEARANCE_KEY, PREFERENCES, resolveTheme } from '../utils/appearance.js';
import { THEME_COLOR_META } from '../utils/palette.js';

/**
 * The inline theme boot script in `index.html` (Fell F4b): it paints the reader's theme before React, so a light reader
 * never sees a dark flash. It is a second copy of `appearance.js`'s resolution, so this runs its real body in jsdom over
 * the 3 x 2 cases and holds it to the store; and it is allow-listed by hash in `nginx.conf`, so a stale hash fails here
 * before it fails (silently, as a flash) in production.
 */
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
const BODY = /<script id="theme-boot">([\s\S]*?)<\/script>/.exec(html)?.[1];

/** Runs the boot script's body as a classic script (an indirect eval is the global scope, as a `<script>` is). */
const boot = () => (0, eval)(BODY);

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = '<meta name="theme-color" content="#0E141B">';
});
afterEach(() => vi.restoreAllMocks());

const systemIs = (light) => {
  window.matchMedia = vi.fn((query) => ({ matches: light && query === '(prefers-color-scheme: light)' }));
};

describe('index.html boot script', () => {
  it('exists, is the first script in the head, and runs before any stylesheet or module', () => {
    expect(BODY).toBeTruthy();
    const at = html.indexOf('<script id="theme-boot">');
    expect(html.slice(0, at)).not.toMatch(/<script|<link/);
    expect(at).toBeLessThan(html.indexOf('</head>'));
    expect(html.indexOf('<meta name="theme-color"')).toBeLessThan(at);
  });

  it.each(PREFERENCES.flatMap((preference) => [[preference, false], [preference, true]]))(
    'preference %s on a system that is light=%s agrees with the store and sets the theme-color meta', (preference, light) => {
      if (preference !== 'system') localStorage.setItem(APPEARANCE_KEY, preference);
      systemIs(light);
      boot();
      const expected = resolveTheme(preference, light);
      expect(document.documentElement.dataset.theme).toBe(expected);
      expect(document.querySelector('meta[name="theme-color"]').getAttribute('content')).toBe(THEME_COLOR_META[expected]);
    },
  );

  it('reads an unknown stored value as Follow system, like the store', () => {
    localStorage.setItem(APPEARANCE_KEY, 'mauve-theme');
    systemIs(true);
    boot();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it.each([[true], [false]])('behaves as Follow system when storage throws (system light=%s), like the store, and never throws', (light) => {
    systemIs(light);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(boot).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe(resolveTheme('system', light));
  });

  it('falls back to a stored choice, or dark, when there is no matchMedia, and never throws', () => {
    window.matchMedia = undefined;
    expect(boot).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('dark');
    localStorage.setItem(APPEARANCE_KEY, 'light');
    expect(boot).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('light');
    window.matchMedia = vi.fn(() => { throw new Error('no media'); });
    localStorage.setItem(APPEARANCE_KEY, 'dark');
    expect(boot).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('tolerates a document with no theme-color meta', () => {
    document.head.innerHTML = '';
    systemIs(true);
    expect(boot).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('is allow-listed by its sha256 in nginx.conf\'s CSP (regenerate the hash when this body changes)', () => {
    const conf = readFileSync(resolve(process.cwd(), '../nginx.conf'), 'utf8');
    const hash = crypto.createHash('sha256').update(BODY).digest('base64');
    expect(conf).toContain(`'sha256-${hash}'`);
  });
});
