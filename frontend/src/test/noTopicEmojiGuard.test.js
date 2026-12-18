import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const SRC = resolve(__dirname, '..');
const cp = (...codes) => String.fromCodePoint(...codes);

// Assembled from code points so this file never contains the literals it forbids.
const BANNED_NAMES = [
  ['coming', 'Up', 'Glyphs'].join(''),
  ['CHIP', 'GLYPHS'].join('_'),
  ['FAMILY', 'GLYPHS'].join('_'),
];
const RETIRED_EMOJI = [
  cp(0x1f30a), // water wave
  cp(0x1f30c), // milky way
  cp(0x2600, 0xfe0f), // sun
  cp(0x1f3dc, 0xfe0f), // desert
  cp(0x2601, 0xfe0f), // cloud
  cp(0x25d0), // half circle
  cp(0x1f319), // crescent moon
  cp(0x1f318), // waning crescent
  cp(0x1f32b, 0xfe0f), // fog
  cp(0x1f338), // cherry blossom
];

// The surfaces that moved to the topic line icons (Fell F5k); the lanes join them in F5k2.
const ICON_SURFACES = [
  /^components\/FurtherAhead[^/]*$/,
  /^components\/WindowComingUp[^/]*$/,
  /^components\/shared\/FamilyTile\.jsx$/,
  /^components\/WindowGlanceLanes[^/]*$/,
  /^utils\/topicPalette\.js$/,
  /^utils\/forecastDetailFacts\.js$/,
  /^components\/map\/LocationSheetFacts\.jsx$/,
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Non-test source files under src, as [path relative to src, text]. */
function sourceFiles() {
  return walk(SRC)
    .map((p) => relative(SRC, p).split('\\').join('/'))
    .filter((rel) => /\.(jsx?|css)$/.test(rel) && !rel.startsWith('test/'))
    .map((rel) => [rel, readFileSync(join(SRC, rel), 'utf8')]);
}

describe('The topic line icons replace the almanac and badge emoji', () => {
  it('never brings back the retired glyph maps anywhere in src', () => {
    const offenders = sourceFiles().flatMap(([rel, text]) => BANNED_NAMES
      .filter((b) => text.includes(b)).map((b) => `${rel}: ${b}`));
    expect(offenders).toEqual([]);
  });

  it('keeps the retired topic emoji out of the surfaces that draw TopicIcon', () => {
    const offenders = sourceFiles()
      .filter(([rel]) => ICON_SURFACES.some((re) => re.test(rel)))
      .flatMap(([rel, text]) => RETIRED_EMOJI
        .filter((e) => text.includes(e)).map((e) => `${rel}: U+${e.codePointAt(0).toString(16)}`));
    expect(offenders).toEqual([]);
  });

  it('checks real files (the walk finds the guarded surfaces)', () => {
    const rels = sourceFiles().map(([rel]) => rel);
    expect(rels).toContain('components/shared/FamilyTile.jsx');
    expect(rels).toContain('utils/forecastDetailFacts.js');
    expect(rels).toContain('components/map/LocationSheetFacts.jsx');
  });
});
