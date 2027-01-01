import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { WARNING_SHOTS } from '../../scripts/guide-shots/shots.mjs';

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
    // The -light twins are pinned to their dark files further down.
    const warnFiles = readdirSync(resolve(GUIDE_DIR, 'shots')).filter((f) => /warn/i.test(f) && !f.endsWith('-light.webp'));
    expect(warnFiles.sort()).toEqual(captured.filter((f) => /warn/i.test(f)).sort());
  });
});

describe('captured screenshots', () => {
  it.each(REAL_CASES)('%s: %s is a real image with alt text and no placeholder', (page, id, file) => {
    const html = source(page);
    // A capture with a light twin is the same <img> inside a <picture>, after the twin's <source>.
    const re = new RegExp(`<figure class="shot[^"]*" id="${id}">(?:<picture><source [^>]*>)?`
      + `<img src="shots/${file}" width="(\\d+)" height="(\\d+)" alt="([^"]{40,})">`);
    const m = html.match(re);
    expect(m, `${page}.html lacks a real image for ${id}`).not.toBeNull();
    expect(existsSync(resolve(GUIDE_DIR, 'shots', file))).toBe(true);
    expect(m[3]).not.toMatch(/all[- ]clear|seeded|not a forecast/i);
    expect(html).not.toMatch(new RegExp(`id="${id}"><div class="ph">`));
  });
});

const LANDING_DIR = resolve(GUIDE_DIR, '..');
/** Every page of the site that can show a picture, as a path under landing/. */
const SITE_PAGES = [
  ...readdirSync(LANDING_DIR).filter((f) => f.endsWith('.html')),
  ...pages.map((p) => `guide/${p}.html`),
];
const pageAt = (rel) => readFileSync(resolve(LANDING_DIR, rel), 'utf8');
const fileAt = (rel, ref) => resolve(LANDING_DIR, dirname(rel), ref);

/** The pixel size a WebP file declares (lossy, lossless or extended). */
function webpSize(path) {
  const b = readFileSync(path);
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  throw new Error(`${path}: not a WebP`);
}

const PICTURE = /<picture><source media="\(prefers-color-scheme: light\)" srcset="([^"]+)"><img src="([^"]+)" width="(\d+)" height="(\d+)"[^>]*><\/picture>/g;
const PICTURES = SITE_PAGES.flatMap((rel) => [...pageAt(rel).matchAll(PICTURE)]
  .map(([, light, dark, width, height]) => [rel, dark, light, Number(width), Number(height)]));

describe('light twins of the captures that show a weather warning', () => {
  it.each(SITE_PAGES)('%s: every <source> and <picture> is a light twin of the expected shape', (rel) => {
    const html = pageAt(rel);
    const whole = [...html.matchAll(PICTURE)].length;
    expect([...html.matchAll(/<source\b/g)].length).toBe(whole);
    expect([...html.matchAll(/<picture\b/g)].length).toBe(whole);
    [...html.matchAll(/<source\b[^>]*\ssrcset="([^"]+)"/g)].forEach(([, ref]) => {
      expect(existsSync(fileAt(rel, ref)), `${rel}: ${ref} is missing`).toBe(true);
    });
  });

  it.each(PICTURES)('%s: %s has its -light twin, both at the size the page states', (rel, dark, light, width, height) => {
    expect(light).toBe(dark.replace(/\.webp$/, '-light.webp'));
    expect(webpSize(fileAt(rel, dark))).toEqual([width, height]);
    expect(webpSize(fileAt(rel, light))).toEqual([width, height]);
    expect(readFileSync(fileAt(rel, light)).equals(readFileSync(fileAt(rel, dark))), `${light} is the dark file`).toBe(false);
  });

  it('are exactly the shots the capture tool takes in both themes', () => {
    const shown = new Set(PICTURES.map(([rel, dark]) => fileAt(rel, dark)));
    // 'map-phone-home' is the one shot that writes outside guide/shots/.
    const taken = WARNING_SHOTS.map((name) => resolve(
      LANDING_DIR, name === 'map-phone-home' ? 'map-phone.webp' : `guide/shots/${name}.webp`,
    ));
    expect([...shown].sort()).toEqual(taken.sort());
  });

  it('leaves no -light file that no page serves', () => {
    const served = PICTURES.map(([rel, , light]) => fileAt(rel, light));
    const onDisk = ['.', 'guide/shots'].flatMap((dir) => readdirSync(resolve(LANDING_DIR, dir))
      .filter((f) => f.endsWith('-light.webp')).map((f) => resolve(LANDING_DIR, dir, f)));
    expect([...new Set(served)].sort()).toEqual(onDisk.sort());
  });
});
