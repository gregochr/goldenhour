// `src/planPage.css` loads with the lazy plan-page chunk, so a rule there is missing for anyone who has not opened the
// page. Same guard as `mapCssBoundary.test.js`: walk the app's import graph without passing through the page and fail on a
// selector that needs no class of the page's own. It also keeps page-only rules out of `index.css`, the entry's sheet.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { UPRIGHT_WIDE_PHONE_QUERY } from '../utils/phoneLayout.js';
import {
  chunkSheetOffence, isMapOnly as isChunkOnly, moduleGraph, requiredClasses, selectorsOf,
} from './mapCssSplitKit.js';

const src = (path) => resolve(process.cwd(), 'src', path);
const PAGE = src('components/plan/TripPlanPage.jsx');

const app = moduleGraph(src('main.jsx'));
const outsidePage = moduleGraph(src('main.jsx'), [PAGE]);

const offence = (selector) => chunkSheetOffence(app, outsidePage, selector);

describe('planPage.css holds only the plan page\'s own rules', () => {
  const selectors = selectorsOf(readFileSync(src('planPage.css'), 'utf8'));

  it('reads the sheet and both graphs', () => {
    expect(selectors.length).toBeGreaterThan(30);
    expect(app.has(PAGE)).toBe(true);
    expect(outsidePage.has(PAGE)).toBe(false);
    // The walk follows `lazy()`, so the strip (eager) is reached without the page.
    expect(outsidePage.has(src('components/plan/TripPlanStrip.jsx'))).toBe(true);
    expect(outsidePage.has(src('components/plan/TripPlanCard.jsx'))).toBe(false);
  });

  it('gives every selector a class that nothing outside the page chunk mentions', () => {
    expect(selectors.map(offence).filter(Boolean)).toEqual([]);
  });

  it('would catch a class the strip uses, and one nothing mentions', () => {
    expect(offence('.wf-plan-strip')).toMatch(/\.wf-plan-strip is used by src\/components\/plan\/TripPlanStrip\.jsx/);
    expect(offence('.wf-no-such-class')).toMatch(/no module mentions/);
    expect(offence('.wf-plan-body .wf-plan-strip')).toBeNull();
  });

  it('is imported by the page alone', () => {
    const importers = [...app].filter(([, info]) => info.imports.some((s) => s.endsWith('planPage.css'))).map(([f]) => f);
    expect(importers).toEqual([PAGE]);
  });

  it('leaves no page-only rule in index.css', () => {
    const stray = selectorsOf(readFileSync(src('index.css'), 'utf8'))
      .filter((selector) => requiredClasses(selector).some((c) => /^wf-(trip|plan)-/.test(c)
        && isChunkOnly(app, outsidePage, c)));
    expect(stray).toEqual([]);
  });

  it('fills the width of an upright 640 to 759px window, and leaves narrower phones their column', () => {
    const wide = [];
    postcss.parse(readFileSync(src('planPage.css'), 'utf8')).walkDecls('max-width', (decl) => {
      if (decl.value === 'none') wide.push([decl.parent.selector, decl.parent.parent.params]);
    });
    expect(wide).toEqual([['.wf-trip-page', UPRIGHT_WIDE_PHONE_QUERY]]);
  });

  it('wraps nothing in a layer', () => {
    const layers = [];
    postcss.parse(readFileSync(src('planPage.css'), 'utf8')).walkAtRules('layer', (at) => layers.push(at.params));
    expect(layers).toEqual([]);
  });
});
