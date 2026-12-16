import { describe, it, expect } from 'vitest';
import {
  css, DARK, ISLAND, LIGHT, islandBody, lightBody, tokenValue,
} from './themeCss.js';
import { LIGHT_BLOCK_SELECTOR, NIGHT_ISLAND_SELECTORS } from './controlsStandard.scan.js';
import { contrast } from './colourContrast.js';

/**
 * The light theme's token blocks (Fell F4b; docs/engineering/fell-restyle-plan.md, "F4b: the light theme" and the F4
 * review amendments). `index.css` holds the dark values in its two `@theme` blocks, then ONE unlayered
 * `:root[data-theme="light"]` block of overrides, then ONE night-island block that puts the dark values back for the
 * aurora banner and the map's aurora window. These tests read the three blocks as data.
 */

/** The dark tokens that have no light twin on purpose: the primary action (warm on both), black, and the aurora plate. */
const INVARIANTS = ['go', 'go-ink', 'shade', 'aurora-plate', 'aurora-plate-edge', 'aurora-ramp-1', 'aurora-ramp-2', 'aurora-ramp-3'];
const isAlias = (value) => /^var\(--color-[a-z0-9-]+\)$/.test(value);

describe('the light block is complete', () => {
  it('declares every colour token, apart from the named invariants and the aliases', () => {
    const missing = [...DARK.keys()].filter((name) => !LIGHT.has(name) && !INVARIANTS.includes(name) && !isAlias(DARK.get(name)));
    expect(missing).toEqual([]);
  });

  it('declares nothing the dark blocks do not (a pruned token\'s override would be dead weight)', () => {
    expect([...LIGHT.keys()].filter((name) => !DARK.has(name))).toEqual([]);
  });

  it('does not redeclare an invariant or an alias', () => {
    expect([...LIGHT.keys()].filter((name) => INVARIANTS.includes(name) || isAlias(DARK.get(name)))).toEqual([]);
  });

  it('names its invariants honestly: each is declared in the dark blocks', () => {
    expect(INVARIANTS.filter((name) => !DARK.has(name))).toEqual([]);
  });

  it('is a single unlayered block after the theme blocks, and there is no prefers-color-scheme twin', () => {
    // Whitespace-tolerant: a block written `:root[data-theme="light"]{` must not slip past the count.
    const opener = new RegExp(`${LIGHT_BLOCK_SELECTOR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`, 'g');
    expect([...css.matchAll(opener)]).toHaveLength(1);
    expect(css.search(opener)).toBeGreaterThan(css.indexOf('@theme static {'));
    expect(css).not.toMatch(/prefers-color-scheme/);
  });

  it('turns the native controls and scrollbars with it: :root is color-scheme dark, the light block light', () => {
    expect(css).toMatch(/\n:root \{\n {2}color-scheme: dark;/);
    expect(lightBody).toMatch(/color-scheme:\s*light/);
  });

  it('carries the non-colour values per theme as custom properties: card shadow, basemap filters', () => {
    expect(css).toMatch(/--shadow-card:\s*0 0 0 0 transparent;/);
    expect(lightBody).toMatch(/--shadow-card:\s*0 1px 2px[^;]*0 6px 18px/);
    expect(lightBody).toMatch(/--basemap-filter:\s*saturate\(\.4\);/);
    expect(lightBody).toMatch(/--basemap-ref-filter:/);
  });

  it('writes a hex or a colour function for every colour (no stray token reference, no empty value)', () => {
    for (const [name, value] of LIGHT) {
      expect(value, `--color-${name}`).toMatch(/^(#[0-9A-Fa-f]{6}|transparent|rgba\([^)]*\)|oklch\([^)]*\))$/);
    }
  });
});

describe('the heat tokens follow the light ramp', () => {
  it('heat-1..5 are the light ramp sampled at each whole star', async () => {
    const { rampFor } = await import('../utils/scoreRamp.js');
    for (const score of [1, 2, 3, 4, 5]) {
      expect(LIGHT.get(`heat-${score}`), `light heat-${score}`).toBe(rampFor('light').hex(score));
      expect(DARK.get(`heat-${score}`), `dark heat-${score}`).toBe(rampFor('dark').hex(score));
    }
  });

  it('heat-sea is the light sea, and the ring-best glow is ring-best at .35', () => {
    expect(LIGHT.get('heat-sea')).toBe('#DBE4EE');
    expect(LIGHT.get('ring-best')).toBe('#B86E12');
    expect(LIGHT.get('ring-best-glow')).toBe('rgba(184, 110, 18, 0.35)');
  });
});

describe('the mark rim (a ramp mark stays findable)', () => {
  it('is the dark edge, byte for byte, in dark: the rim the marks already wore', () => {
    expect(DARK.get('mark-rim')).toBe(DARK.get('edge'));
  });

  it('is a slate edge in light that the lightest ramp fill (1★) clears 3:1 against', () => {
    expect(contrast(LIGHT.get('mark-rim'), LIGHT.get('heat-1'))).toBeGreaterThanOrEqual(3);
  });

  it('and the rim itself reads on the Light Gray basemap (3:1 on land and sea)', () => {
    // Sampled from screenshots of the app at zoom 7, 9 and 12 (Light Gray Base through `--basemap-filter: saturate(.4)`):
    // land #EFEFEF (built-up #E8E8E8), sea and lakes #D0CFD1 (#CFCED0).
    for (const ground of ['#EFEFEF', '#E8E8E8', '#D0CFD1', '#CFCED0']) {
      expect(contrast(LIGHT.get('mark-rim'), ground), `rim on ${ground}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('the night island', () => {
  it('is one block whose selector list is exactly the four sanctioned scopes (banner, aurora lane, map pane, selection ring)', () => {
    const opener = `${NIGHT_ISLAND_SELECTORS.join(',\n')} {`;
    expect(css.split(opener)).toHaveLength(2);
    expect(NIGHT_ISLAND_SELECTORS).toHaveLength(4);
    expect(islandBody).not.toBeNull();
  });

  it('puts every light-overridden colour back at its dark value, byte for byte, and nothing else', () => {
    // Every light-overridden token, plus every ALIAS: an alias resolves at :root, so inside the island it would stay light
    // unless restated there (the banner's NLC text reads `--color-astro`, an alias).
    const aliases = [...DARK.keys()].filter((name) => isAlias(DARK.get(name)));
    expect(aliases.length).toBeGreaterThan(0);
    expect([...ISLAND.keys()].sort()).toEqual([...new Set([...LIGHT.keys(), ...aliases])].sort());
    for (const [name, value] of ISLAND) expect(value, `--color-${name}`).toBe(DARK.get(name));
    expect(islandBody).toMatch(/color-scheme:\s*dark/);
    expect(islandBody).toMatch(/--basemap-filter:\s*saturate\(\.5\) sepia\(\.32\) brightness\(\.9\) contrast\(1\.08\)/);
  });

  it('keeps the aurora banner\'s text readable on its plate (the plate is the dark surface), and the plate louder than the page', () => {
    const plate = ISLAND.get('surface');
    for (const text of ['ink', 'ink-2', 'ink-3']) {
      expect(contrast(ISLAND.get(text), plate), `${text} on the plate`).toBeGreaterThanOrEqual(4.5);
    }
    // The severity inks the banner paints (`AURORA_BANNER`): text on the plate.
    for (const ink of ['#A8FFC4', '#8CE6B6']) expect(contrast(ink, plate), ink).toBeGreaterThanOrEqual(4.5);
    expect(contrast(plate, LIGHT.get('bg'))).toBeGreaterThanOrEqual(10);
  });

  it('resolves dark inside and light outside: tokenValue under light still reads the light block', () => {
    expect(tokenValue('ink', 'light')).toBe('#132030');
    expect(ISLAND.get('ink')).toBe('#EDF2F7');
  });

  it('breathes in light as a 4px ring in the light aurora colour at 55%, off under reduced motion; dark keeps its glow', () => {
    expect(lightBody).toMatch(/--shadow-breath-peak:\s*var\(--shadow-banner\), 0 0 0 4px color-mix\(in srgb, var\(--color-aurora\) 55%, transparent\)/);
    expect(lightBody).toMatch(/--shadow-breath-rest:\s*var\(--shadow-banner\)/);
    expect(css).toMatch(/\.wf-aurora-breathe\s*\{\s*animation:\s*breathe 3\.2s ease-in-out infinite/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.wf-aurora-breathe\s*\{\s*animation:\s*none/);
    // The ring is read from the ROOT, so it resolves to the light aurora, not the island's dark one.
    expect(LIGHT.get('aurora')).toBe('#004C34');
    expect(contrast(LIGHT.get('aurora'), LIGHT.get('bg'))).toBeGreaterThanOrEqual(3);
  });

  it('keeps the postcode nudge calm: aliases of the ink steps (owner, 2026-12-16), so it reads on both themes', () => {
    expect(DARK.get('nudge')).toBe('var(--color-ink-2)');
    expect(DARK.get('nudge-2')).toBe('var(--color-ink)');
    expect(LIGHT.has('nudge')).toBe(false);
    expect(LIGHT.has('nudge-2')).toBe(false);
    for (const theme of ['dark', 'light']) {
      expect(contrast(tokenValue('ink-2', theme), tokenValue('bg', theme))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
