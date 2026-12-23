import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Pins the guide's screenshot placeholders and captured figures, starting with the weather warnings ones (docs/engineering/weather-warnings-screenshots.md).
 * A placeholder is a `<figure class="shot" id="shot-...">` holding a `.ph` block; when the real capture
 * lands the block becomes an `<img>`, so the figure id must survive (the overview page links to it).
 */
const GUIDE_DIR = resolve(process.cwd(), '../landing/guide');
const pages = readdirSync(GUIDE_DIR).filter((f) => f.endsWith('.html')).map((f) => f.replace(/\.html$/, ''));
const source = (page) => readFileSync(resolve(GUIDE_DIR, `${page}.html`), 'utf8');
const shotIds = (html) => [...html.matchAll(/<figure[^>]*\sid="(shot-[^"]+)"/g)].map((m) => m[1]);

const PLACEHOLDERS = {
  'weather-warnings': ['shot-warn-stale', 'shot-warn-ask'],
  'further-ahead': ['shot-warn-coming-up'],
};
/** Placeholders replaced by a real capture: the figure id stays, the `.ph` block becomes a WebP the page can load. */
const REAL_IMAGES = {
  map: { 'shot-warn-map-chips': 'warn-map-chips.webp', 'shot-warn-map-open': 'warn-map-open.webp', 'shot-warn-callout': 'warn-callout.webp', 'shot-warn-places': 'warn-places.webp', 'shot-warn-region-label': 'warn-region-label.webp', 'shot-map-place-panel': 'map-place-panel.webp', 'shot-tide-match': 'tide-match.webp' },
  'weather-warnings': { 'shot-warn-where': 'warn-where.webp' },
  'this-week': { 'shot-open': 'open-map.webp', 'shot-warn-lanes': 'this-week-warning.webp' },
  'finding-places': { 'shot-find-open': 'find-open.webp' },
  'your-places': { 'shot-star-toggle': 'bookmark-undo.webp' },
  'night-sky': { 'shot-banner': 'aurora-banner.webp' },
};
const REAL_CASES = Object.entries(REAL_IMAGES).flatMap(([page, m]) => Object.entries(m).map(([id, file]) => [page, id, file]));
const CASES = Object.entries(PLACEHOLDERS).flatMap(([page, ids]) => ids.map((id) => [page, id]));

describe('guide screenshot ids', () => {
  it.each(pages)('%s: every shot-* id is unique', (page) => {
    const ids = shotIds(source(page));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps warning shot ids unique across all pages', () => {
    const all = pages.flatMap((p) => shotIds(source(p))).filter((id) => id.startsWith('shot-warn-'));
    expect(all.length).toBe(CASES.length + REAL_CASES.filter(([, id]) => id.startsWith('shot-warn-')).length);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('weather warnings placeholders', () => {
  it.each(CASES)('%s: %s is a labelled placeholder with a caption', (page, id) => {
    const re = new RegExp(
      `<figure class="shot[^"]*" id="${id}"><div class="ph"><span>Screenshot · [^<]+</span></div>`
      + '<figcaption>([^<]+)</figcaption></figure>',
    );
    const m = source(page).match(re);
    expect(m, `${page}.html lacks a complete placeholder ${id}`).not.toBeNull();
    expect(m[1].length).toBeGreaterThan(20);
    expect(m[1]).not.toMatch(/all[- ]clear|no warnings/i);
  });

  it('links from the overview only to captured shots, and to every captured warning shot', () => {
    const links = [...source('weather-warnings').matchAll(/href="([a-z-]+)\.html#(shot-warn-[^"]+)"/g)].map(
      ([, page, id]) => [page, id],
    );
    links.forEach(([page, id]) => {
      expect(REAL_IMAGES[page]?.[id], `${page}.html#${id} is not a captured image (placeholders are hidden)`).toBeDefined();
      expect(shotIds(source(page))).toContain(id);
    });
    const linked = new Set(links.map(([page, id]) => `${page}#${id}`));
    const unlinked = REAL_CASES.filter(([page, id]) => id.startsWith('shot-warn-') && !linked.has(`${page}#${id}`));
    expect(unlinked.map(([page, id]) => `${page}#${id}`), 'captured warning shots the overview does not link').toEqual([]);
  });

  it('adds image files only for the captured shots', () => {
    const captured = REAL_CASES.map(([, , file]) => file);
    const warnFiles = readdirSync(resolve(GUIDE_DIR, 'shots')).filter((f) => /warn/i.test(f));
    expect(warnFiles.sort()).toEqual(captured.filter((f) => /warn/i.test(f)).sort());
  });
});

describe('captured screenshots', () => {
  it.each(REAL_CASES)('%s: %s is a real image with alt text and no placeholder', (page, id, file) => {
    const html = source(page);
    const re = new RegExp(`<figure class="shot[^"]*" id="${id}"><img src="shots/${file}" width="(\\d+)" height="(\\d+)" alt="([^"]{40,})">`);
    const m = html.match(re);
    expect(m, `${page}.html lacks a real image for ${id}`).not.toBeNull();
    expect(existsSync(resolve(GUIDE_DIR, 'shots', file))).toBe(true);
    expect(m[3]).not.toMatch(/all[- ]clear|seeded|not a forecast/i);
    expect(html).not.toMatch(new RegExp(`id="${id}"><div class="ph">`));
  });
});
