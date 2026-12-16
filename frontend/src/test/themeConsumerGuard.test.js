import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Fell F4a's guard on the theme plumbing (docs/engineering/fell-restyle-plan.md, F4 review amendments 3 and 4):
 * a themed colour is read through `paletteFor(theme)` / `rampFor(theme)`, which a painter takes from `useTheme()` and
 * puts in its dependency list, so a theme change repaints it. A module that reaches a themed constant from
 * `palette.js` any other way (a named import, a re-export, a namespace import, a dynamic import) has frozen it at load
 * and would paint dark on a light screen. Only `palette.js` and `scoreRamp.js` (which builds the ramps from the stop
 * lists) may name them; the old per-call ramp exports are gone for good, and nothing outside those two files may call
 * `paletteFor`/`rampFor` with a literal theme (a painter takes the theme from `useTheme()`).
 */
const SRC = join(process.cwd(), 'src');
const THEMED = /^(HEAT_[A-Z_]+|STOPS_[A-Z]+|MAP_RING_STROKE|VIEWLINE_LIVE|VIEWLINE_THUMB|LIGHT_[A-Z_]+|TOPIC_[A-Z_]+|mapCoastStroke|PALETTE|RAMPS)$/;
const OWNERS = new Set(['utils/palette.js', 'utils/scoreRamp.js']);

function sources(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'test' ? [] : sources(path);
    return /\.(js|jsx)$/.test(entry) && !/\.test\./.test(entry) ? [path] : [];
  });
}

const FILES = sources(SRC).map((path) => ({ rel: relative(SRC, path), text: readFileSync(path, 'utf8') }));

/** A module specifier ending in `/<name>` or `/<name>.js`, in either quote style. */
const spec = (name) => `['"][^'"]*/${name}(?:\\.js)?['"]`;
const SPECS = { palette: spec('palette'), scoreRamp: spec('scoreRamp') };

/**
 * Every way a file can reach a module's exports by name or wholesale: `import { a as b } from`, `export { a } from`,
 * `import * as ns from`, `export * from`, and a dynamic `import('...')`.
 *
 * @param {string} text the source
 * @param {'palette'|'scoreRamp'} mod the module
 * @returns {{named: string[], wholesale: string[]}} the names taken, and the forms that take everything
 */
export function reach(text, mod) {
  const named = [];
  const wholesale = [];
  for (const m of text.matchAll(new RegExp(`(?:import|export)\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*${SPECS[mod]}`, 'g'))) {
    m[1].split(',').forEach((n) => named.push(n.trim().split(/\s+as\s+/)[0]));
  }
  for (const m of text.matchAll(new RegExp(`import\\s*\\*\\s*as\\s+\\w+\\s*from\\s*${SPECS[mod]}`, 'g'))) wholesale.push(m[0]);
  for (const m of text.matchAll(new RegExp(`export\\s*\\*(?:\\s*as\\s+\\w+)?\\s*from\\s*${SPECS[mod]}`, 'g'))) wholesale.push(m[0]);
  for (const m of text.matchAll(new RegExp(`import\\s*\\(\\s*${SPECS[mod]}\\s*\\)`, 'g'))) wholesale.push(m[0]);
  return { named: named.filter(Boolean), wholesale };
}

/** A literal-theme call, which only the two owners may make (a painter takes `useTheme()`'s value). */
const LITERAL_THEME = /\b(?:paletteFor|rampFor)\(\s*['"`](?:dark|light)['"`]\s*\)/g;

/** The offences in {@code files}: a themed name reached from palette.js, or a literal-theme call. */
export function offences(files) {
  return files.filter((f) => !OWNERS.has(f.rel)).flatMap((f) => {
    const p = reach(f.text, 'palette');
    return [
      ...p.named.filter((n) => THEMED.test(n)).map((n) => `${f.rel}: imports ${n}`),
      ...p.wholesale.map((w) => `${f.rel}: takes the whole palette module (${w})`),
      ...(f.text.match(LITERAL_THEME) || []).map((c) => `${f.rel}: literal theme ${c}`),
    ];
  });
}

describe('the theme plumbing guard', () => {
  it('finds the sources it is meant to scan', () => {
    expect(FILES.length).toBeGreaterThan(300);
    expect(FILES.some((f) => f.rel === 'utils/palette.js')).toBe(true);
  });

  it('has no module but palette.js and scoreRamp.js reach a themed constant, and none calls with a literal theme', () => {
    expect(offences(FILES)).toEqual([]);
  });

  it('has only scoreRamp.js import the stop lists, and nobody re-export them or the palette tables', () => {
    const stops = FILES.filter((f) => reach(f.text, 'palette').named.some((n) => /^STOPS_/.test(n))).map((f) => f.rel);
    expect(stops).toEqual(['utils/scoreRamp.js']);
    const reexports = FILES
      .filter((f) => !OWNERS.has(f.rel))
      .filter((f) => new RegExp(`export\\s*(?:\\*|\\{[^}]*\\})\\s*from\\s*${SPECS.palette}`).test(f.text))
      .map((f) => f.rel);
    expect(reexports).toEqual([]);
  });

  it('has no surviving per-call ramp import or export from scoreRamp.js', () => {
    const offenders = FILES
      .filter((f) => reach(f.text, 'scoreRamp').named.some((n) => /^(rampHex|rampRgb|rampGradientCss)$/.test(n)))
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

describe('the guard catches every way round it (fixtures)', () => {
  const bad = (text) => offences([{ rel: 'components/Bad.jsx', text }]);

  it.each([
    ["import { HEAT_SEA } from '../utils/palette.js';", 'imports HEAT_SEA'],
    ['import { HEAT_SEA } from "../utils/palette";', 'imports HEAT_SEA'],
    ["import {\n  paletteFor,\n  TOPIC_SWATCH as swatch,\n} from '../utils/palette.js';", 'imports TOPIC_SWATCH'],
    ["import { PALETTE } from '../utils/palette';", 'imports PALETTE'],
    ["import { RAMPS } from '../utils/palette.js';", 'imports RAMPS'],
    ["export { HEAT_PLATE } from '../utils/palette.js';", 'imports HEAT_PLATE'],
    ["export { STOPS_DARK as dark } from './palette';", 'imports STOPS_DARK'],
    ["import * as palette from '../utils/palette.js';", 'takes the whole palette module'],
    ['import * as p from "../utils/palette";', 'takes the whole palette module'],
    ["export * from '../utils/palette.js';", 'takes the whole palette module'],
    ["const m = await import('../utils/palette.js');", 'takes the whole palette module'],
    ['const m = import("../utils/palette");', 'takes the whole palette module'],
    ["const p = paletteFor('dark');", "literal theme paletteFor('dark')"],
    ['const r = rampFor("light");', 'literal theme rampFor("light")'],
    ['const r = rampFor( `dark` );', 'literal theme rampFor( `dark` )'],
  ])('flags %j', (text, expected) => {
    const found = bad(text);
    expect(found.length).toBeGreaterThan(0);
    expect(found.join('\n')).toContain(expected);
  });

  it.each([
    "import { paletteFor, BANNER_PALETTE, AURORA_BANNER } from '../utils/palette.js';",
    "import { rampFor } from '../utils/scoreRamp.js';",
    'const p = paletteFor(theme);',
    "import { HEAT_SEA } from '../utils/other.js';",
  ])('lets %j through', (text) => {
    expect(bad(text)).toEqual([]);
  });

  it('exempts the two owners', () => {
    expect(offences([{ rel: 'utils/palette.js', text: "const x = paletteFor('dark');" }])).toEqual([]);
    expect(offences([{ rel: 'utils/scoreRamp.js', text: "import { STOPS_DARK } from './palette.js';" }])).toEqual([]);
  });

  it('flags the old per-call ramp names through every form', () => {
    expect(reach("export { rampHex } from './scoreRamp';", 'scoreRamp').named).toEqual(['rampHex']);
    expect(reach('import { rampRgb as r } from "../utils/scoreRamp.js";', 'scoreRamp').named).toEqual(['rampRgb']);
  });
});
