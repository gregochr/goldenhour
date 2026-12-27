import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';

/**
 * Pins the Fell icon (docs/engineering/fell-restyle-plan.md, "The icon in Fell"): the landing theme-color
 * pair, the flat favicon.svg in both homes, and the PNG sizes the manifest declares. Reads files from disk,
 * as `landingNginxConf.test.js` does.
 */
const ROOT = resolve(__dirname, '../../..');
const LANDING = join(ROOT, 'landing');
const PUBLIC = join(ROOT, 'frontend/public');

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const pages = walk(LANDING).filter((p) => p.endsWith('.html'));

/** Width, height and colour type from a PNG's IHDR chunk (bytes 16-23 are the size, byte 25 the colour type). */
function pngHeader(path) {
  const b = readFileSync(path);
  expect(b.subarray(1, 4).toString('latin1')).toBe('PNG');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colourType: b[25] };
}

describe('landing theme-color', () => {
  it('finds the landing pages', () => {
    expect(pages.length).toBeGreaterThanOrEqual(14);
  });

  it.each(pages)('%s carries no old warm colour and exactly the dark and light pair', (page) => {
    const html = readFileSync(page, 'utf8');
    expect(html).not.toMatch(/theme-color[^>]*#181210/i);
    const tags = html.match(/<meta name="theme-color"[^>]*>/g) ?? [];
    if (tags.length === 0) return;
    expect(tags).toEqual([
      '<meta name="theme-color" content="#0E141B" media="(prefers-color-scheme: dark)">',
      '<meta name="theme-color" content="#F2F5F8" media="(prefers-color-scheme: light)">',
    ]);
  });
});

describe('favicon.svg', () => {
  const app = readFileSync(join(PUBLIC, 'favicon.svg'));
  const site = readFileSync(join(LANDING, 'favicon.svg'));

  it('is flat paths: no text, no embedded image', () => {
    for (const svg of [app, site]) {
      const s = svg.toString('utf8');
      expect(s).not.toContain('<text');
      expect(s).not.toContain('<image');
    }
  });

  it('is byte-identical in the app and the site', () => {
    expect(app.equals(site)).toBe(true);
  });
});

describe('icon PNGs', () => {
  const config = readFileSync(resolve(ROOT, 'frontend/vite.config.js'), 'utf8');

  it.each([
    ['favicon.png', 48],
    ['apple-touch-icon.png', 180],
    ['pwa-192x192.png', 192],
    ['pwa-512x512.png', 512],
    ['pwa-maskable-512x512.png', 512],
  ])('%s is %i px square', (name, size) => {
    const { width, height } = pngHeader(join(PUBLIC, name));
    expect([width, height]).toEqual([size, size]);
  });

  it('matches the sizes the manifest declares', () => {
    const declared = [...config.matchAll(/src: '(pwa-[^']+\.png)', sizes: '(\d+)x(\d+)'/g)];
    expect(declared).toHaveLength(3);
    for (const [, src, w, h] of declared) {
      const header = pngHeader(join(PUBLIC, src));
      expect([header.width, header.height]).toEqual([Number(w), Number(h)]);
    }
  });

  it('keeps the landing copies identical to the app copies', () => {
    for (const name of ['favicon.png', 'apple-touch-icon.png']) {
      expect(readFileSync(join(LANDING, name)).equals(readFileSync(join(PUBLIC, name)))).toBe(true);
    }
  });

  it('ships the opaque icons as RGB (the maskable one has ground to every edge, so no alpha)', () => {
    // Colour type 2 is RGB with no alpha channel. Decoding pixels would need a PNG library, so the corner
    // check is this IHDR assertion instead: an alpha-less image cannot have transparent corners.
    for (const name of ['apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png']) {
      expect(pngHeader(join(PUBLIC, name)).colourType).toBe(2);
    }
  });
});

describe('extra reference renders', () => {
  it('are not shipped', () => {
    for (const dir of [PUBLIC, LANDING]) {
      expect(readdirSync(dir).filter((n) => n.startsWith('extra-favicon'))).toEqual([]);
    }
  });
});
