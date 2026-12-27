// `src/map.css` loads with the lazy map chunk, so a rule there is missing for anyone who has not opened the map. This
// guard walks the app's own import graph (static and `lazy()`) without passing through the map pane and fails on a
// selector that needs no class of the map's own: reusing a map class on This week or in Operations turns it red.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import postcss from 'postcss';
import { isMapOnly, mentionedBy, moduleGraph, requiredClasses, splitTopLevel } from './mapCssSplitKit.js';

const src = (path) => resolve(process.cwd(), 'src', path);
const PANE = src('components/WindowFirstMapPane.jsx');

const app = moduleGraph(src('main.jsx'));
const outsideMap = moduleGraph(src('main.jsx'), [PANE]);

/** Every selector of every style rule in `text`, keyframe steps aside. */
function selectorsOf(text) {
  const out = [];
  postcss.parse(text).walkRules((rule) => {
    if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
    out.push(...splitTopLevel(rule.selector));
  });
  return out;
}

/** Why `selector` may not live in `map.css`, or null. */
function offence(selector) {
  const classes = requiredClasses(selector);
  if (classes.some((c) => isMapOnly(app, outsideMap, c))) return null;
  const used = classes
    .map((c) => [c, mentionedBy(outsideMap, c)])
    .filter(([, file]) => file)
    .map(([c, file]) => `.${c} is used by ${relative(process.cwd(), file)}`);
  return `${selector}: ${used.join('; ') || 'no module mentions any class it needs'}`;
}

describe('map.css holds only the map view\'s own rules', () => {
  const selectors = selectorsOf(readFileSync(src('map.css'), 'utf8'));

  it('reads the sheet and both graphs', () => {
    expect(selectors.length).toBeGreaterThan(500);
    expect(app.has(PANE)).toBe(true);
    expect(outsideMap.has(PANE)).toBe(false);
    // The walk follows `lazy()`: This week's strip and the Operations view are reached without the pane.
    expect(outsideMap.has(src('components/WindowFirstHeatStrip.jsx'))).toBe(true);
    expect(outsideMap.has(src('components/ManageView.jsx'))).toBe(true);
    expect(outsideMap.has(src('components/MapView.jsx'))).toBe(false);
  });

  it('gives every selector a class that nothing outside the map chunk mentions', () => {
    expect(selectors.map(offence).filter(Boolean)).toEqual([]);
  });

  it('would catch a class This week uses, and one nothing mentions', () => {
    expect(offence('.wf-hday')).toMatch(/\.wf-hday is used by src\/components\/heatstrip\/HeatDayHeader\.jsx/);
    expect(offence('.wf-map-screen .wf-no-such-class')).toMatch(/\.wf-map-screen is used by/);
    expect(offence('.wf-no-such-class')).toMatch(/no module mentions/);
    expect(offence('div:not(.wf-win-pill)')).toMatch(/no module mentions/);
    expect(offence('.wf-win-pill .wf-hday')).toBeNull();
  });

  it('is imported by the map pane alone, after MapView has brought leaflet.css in', () => {
    const importers = [...app].filter(([, info]) => info.imports.some((s) => s.endsWith('map.css'))).map(([f]) => f);
    expect(importers).toEqual([PANE]);
    const { imports } = app.get(PANE);
    expect(imports.indexOf('../map.css')).toBeGreaterThan(imports.indexOf('./MapView.jsx'));
  });

  it('keeps @reference first and wraps nothing in a layer', () => {
    const text = readFileSync(src('map.css'), 'utf8');
    expect(text.startsWith('@reference "./index.css";\n')).toBe(true);
    const layers = [];
    postcss.parse(text).walkAtRules('layer', (at) => layers.push(at.params));
    expect(layers).toEqual([]);
  });
});
