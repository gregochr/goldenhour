import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Fell F4a's guard on the theme plumbing (docs/engineering/fell-restyle-plan.md, F4 review amendments 3 and 4):
 * a themed colour is read through `paletteFor(theme)` / `rampFor(theme)`, which a painter takes from `useTheme()` and
 * puts in its dependency list, so a theme change repaints it. A module that imports a themed constant by NAME from
 * `palette.js` has frozen it at load and would paint dark on a light screen. Only `palette.js` and `scoreRamp.js`
 * (which builds the ramps from the stop lists) may name them; the old per-call ramp exports are gone for good.
 */
const SRC = join(process.cwd(), 'src');
const THEMED = /^(HEAT_[A-Z_]+|STOPS_[A-Z]+|MAP_RING_STROKE|VIEWLINE_LIVE|VIEWLINE_THUMB|LIGHT_[A-Z_]+|TOPIC_[A-Z_]+|mapCoastStroke)$/;
const OWNERS = new Set(['utils/palette.js', 'utils/scoreRamp.js']);

function sources(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'test' ? [] : sources(path);
    return /\.(js|jsx)$/.test(entry) && !/\.test\./.test(entry) ? [path] : [];
  });
}

const FILES = sources(SRC).map((path) => ({ rel: relative(SRC, path), text: readFileSync(path, 'utf8') }));

/** The names a file imports from a palette module, however its braces are laid out. */
function paletteImports(text) {
  const names = [];
  for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[^']*\/palette\.js'/g)) {
    m[1].split(',').forEach((n) => names.push(n.trim().split(/\s+as\s+/)[0]));
  }
  return names.filter(Boolean);
}

describe('the theme plumbing guard', () => {
  it('finds the sources it is meant to scan', () => {
    expect(FILES.length).toBeGreaterThan(300);
    expect(FILES.some((f) => f.rel === 'utils/palette.js')).toBe(true);
  });

  it('has no module but palette.js and scoreRamp.js import a themed constant by name', () => {
    const offenders = FILES
      .filter((f) => !OWNERS.has(f.rel))
      .flatMap((f) => paletteImports(f.text).filter((n) => THEMED.test(n)).map((n) => `${f.rel}: ${n}`));
    expect(offenders).toEqual([]);
  });

  it('has only scoreRamp.js import the stop lists, and nobody re-export a themed constant', () => {
    const stops = FILES.filter((f) => paletteImports(f.text).some((n) => /^STOPS_/.test(n))).map((f) => f.rel);
    expect(stops).toEqual(['utils/scoreRamp.js']);
  });

  it('has no surviving per-call ramp import or export from scoreRamp.js', () => {
    const offenders = FILES
      .filter((f) => [...f.text.matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*'[^']*\/scoreRamp\.js'/g)]
        .some((m) => /\b(rampHex|rampRgb|rampGradientCss)\b/.test(m[1])))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
    expect(FILES.find((f) => f.rel === 'utils/scoreRamp.js').text).not.toMatch(/export (function|const) ramp(Hex|Rgb|GradientCss)\b/);
  });

  it('has the kernel, the masks, the contours and the draw host free of palette and ramp defaults', () => {
    ['utils/heatFieldKernel.js', 'utils/heatFieldMasks.js', 'utils/heatFieldContours.js', 'utils/heatFieldDraw.js']
      .forEach((rel) => {
        const text = FILES.find((f) => f.rel === rel).text;
        expect(text, rel).not.toMatch(/from '\.\/palette\.js'/);
        expect(text, rel).not.toMatch(/from '\.\/scoreRamp\.js'/);
      });
  });
});
