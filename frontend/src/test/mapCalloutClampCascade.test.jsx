import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { SHEET_FIRST_VIEW_MIN, SHEET_FIRST_VIEW_SHARE } from '../utils/placeSheet.js';

/**
 * The callout's three-line clamp and the phone sheet's two views, asserted against the REAL `index.css` — increment
 * §1 (`docs/design/map-tab-v2/INCREMENT_sheet_and_tide.md`).
 *
 * <h2>Why a source-level test and not a rendered one</h2>
 *
 * <p>jsdom implements neither `-webkit-line-clamp` nor layout, so `MapCallout.test.jsx` can only
 * assert the DOM nesting (the caption is a sibling of the clamped box, not a descendant). A review
 * lens pointed out that leaves the increment's two load-bearing CSS rules unpinned: moving the clamp
 * onto the button, or adding a `display: block` to the clamped span, are the exact failures the
 * increment records ("which is how the clamp died once already") and neither would fail a test.
 *
 * <p>So this file uses the slicer technique the repo already has (`mapPanelInkCascade`,
 * `mapFullFrameCascade`) and pins the declarations themselves. It proves the rules are WRITTEN as
 * intended, not that Chrome honours them — the browser half is verified by measurement and recorded
 * in the commit (clamp held at 56px client / 150px scroll on a 396-character narrative).
 */

const CSS_PATH = resolve(process.cwd(), 'src/index.css');

/** `index.css` with comments stripped, so a value quoted in prose can never satisfy a test. */
function css() {
  expect(existsSync(CSS_PATH), `index.css not found at ${CSS_PATH} — run vitest from frontend/`)
    .toBe(true);
  return readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Every rule body whose selector is exactly `selector`, in source order. */
function bodies(selector) {
  const re = new RegExp(
    `(^|})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'gm',
  );
  const out = [];
  let m;
  const source = css();
  while ((m = re.exec(source)) !== null) out.push(m[2]);
  return out;
}

/** The declared value of `prop` across every rule for `selector` — last wins, as the cascade does. */
function declared(selector, prop) {
  const all = bodies(selector);
  expect(all.length, `no rule found for "${selector}"`).toBeGreaterThan(0);
  let value = null;
  for (const body of all) {
    const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'm').exec(body);
    if (m) value = m[1].trim();
  }
  return value;
}

describe('the PHONE card clamp — increment §1 (the docked panel has none: see mapPlacePanelCascade.test.jsx)', () => {
  it('clamps the INNER span, and gives it the box the clamp requires', () => {
    // `-webkit-line-clamp` is inert outside `display: -webkit-box` with a vertical box-orient, and
    // needs `overflow: hidden` to actually hide the overflow. All four must be on one element.
    expect(declared('.wf-callout-reason-text', '-webkit-line-clamp')).toBe('3');
    expect(declared('.wf-callout-reason-text', 'display')).toBe('-webkit-box');
    expect(declared('.wf-callout-reason-text', '-webkit-box-orient')).toBe('vertical');
    expect(declared('.wf-callout-reason-text', 'overflow')).toBe('hidden');
  });

  it('does NOT clamp the button — that would take the caption with it', () => {
    // The increment's own note: putting the clamp on the button clamps `Four days here ›` away
    // along with the prose, and dies to any later `display: block` in the same stylesheet.
    expect(declared('.wf-callout-reason', '-webkit-line-clamp')).toBeNull();
    expect(declared('.wf-callout-reason', 'display')).toBe('block');
  });

  it('keeps the prose selectable — a button is user-select:none in Firefox', () => {
    expect(declared('.wf-callout-reason-text', 'user-select')).toBe('text');
  });

});

describe('the phone place sheet\'s two views (one-place-card-plan.md section 4)', () => {
  it('caps the first view at the share utils/placeSheet.js states, and the full view under the window control', () => {
    expect(declared('.wf-psheet', 'max-height')).toBe(`max(${Math.round(SHEET_FIRST_VIEW_SHARE * 100)}%, ${SHEET_FIRST_VIEW_MIN}px)`);
    expect(declared('.wf-psheet[data-view=\'full\']', 'max-height'))
      .toBe('calc(100% - var(--psh, 74px) - var(--wf-chrome-tl-h, 44px) - 20px)');
    expect(declared('.wf-psheet', 'bottom')).toBe('var(--psh, 74px)');
  });

  it('puts the squeeze on the body alone, which is always rendered', () => {
    expect(declared('.wf-psheet > :not(.wf-callout-body)', 'flex')).toBe('none');
    expect(declared('.wf-callout-body', 'overflow-y')).toBe('auto');
    expect(declared('.wf-callout-body', 'min-height')).toBe('0');
    // The first view scrolls its middle, so the foot (Leave by) stays on screen; the strip claims no squeeze.
    expect(declared('.wf-psheet[data-view=\'first\'] .wf-psheet-body', 'overflow')).toBe('hidden');
    expect(declared('.wf-psheet[data-view=\'first\'] .wf-psheet-first', 'overflow-y')).toBe('auto');
    expect(declared('.wf-callout-strip', 'flex')).toBeNull();
  });

  it('fights no scroll or pan: only the grabber and head claim the touch', () => {
    expect(declared('.wf-psheet-grab', 'touch-action')).toBe('none');
    expect(declared('.wf-psheet-head', 'touch-action')).toBe('none');
    expect(declared('.wf-psheet', 'touch-action')).toBeNull();
    expect(declared('.wf-callout-body', 'touch-action')).toBeNull();
  });
});

describe('the docked place panel never clamps the write-up (map-place-panel-plan.md K2)', () => {
  it('clears the card\'s clamp on the panel, so the whole prose shows', () => {
    // The base rule still clamps the phone card; the panel's own, more specific, rule undoes all of it.
    expect(declared('.wf-place-panel .wf-callout-reason-text', 'display')).toBe('block');
    expect(declared('.wf-place-panel .wf-callout-reason-text', '-webkit-line-clamp')).toBe('unset');
    expect(declared('.wf-place-panel .wf-callout-reason-text', 'overflow')).toBe('visible');
  });

  it('keeps the button a plain block, and the prose selectable', () => {
    expect(declared('.wf-callout-reason', 'display')).toBe('block');
    expect(declared('.wf-place-panel .wf-callout-reason', '-webkit-line-clamp')).toBeNull();
  });
});
