import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { SHEET_FIRST_VIEW_MIN, SHEET_FIRST_VIEW_SHARE } from '../utils/placeSheet.js';

/**
 * The place card's written why and the phone sheet's two views, asserted against the REAL `index.css`.
 *
 * <p>jsdom implements no layout, so nothing else resolves what a class paints: this pins the declarations. It proves
 * the rules are WRITTEN as intended, not that Chrome honours them (the browser half is a measurement, on the PR).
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

describe('the written why is never clamped (one-place-card-plan.md section 5)', () => {
  it('prints the whole paragraph on the phone and the panel alike: no clamp rule anywhere', () => {
    expect(css()).not.toContain('wf-callout-reason-text');
    expect(declared('.wf-callout-reason', '-webkit-line-clamp')).toBeNull();
    expect(declared('.wf-callout-reason', 'overflow')).toBeNull();
    expect(declared('.wf-place-panel .wf-callout-reason', '-webkit-line-clamp')).toBeNull();
  });
});

describe('the phone place sheet\'s two views (one-place-card-plan.md section 4)', () => {
  it('caps the first view at the share utils/placeSheet.js states, and the full view under the window control', () => {
    expect(declared('.wf-psheet', 'max-height')).toBe(`max(${Math.round(SHEET_FIRST_VIEW_SHARE * 100)}%, ${SHEET_FIRST_VIEW_MIN}px)`);
    expect(declared('.wf-psheet[data-view=\'full\']', 'max-height'))
      .toBe(`max(calc(100% - var(--psh, 74px) - var(--wf-chrome-tl-h, 44px) - 20px), ${Math.round(SHEET_FIRST_VIEW_SHARE * 100)}%, ${
        SHEET_FIRST_VIEW_MIN}px)`);
    expect(declared('.wf-psheet', 'bottom')).toBe('var(--psh, 74px)');
  });

  it('puts the squeeze on the body alone, which is always rendered', () => {
    expect(declared('.wf-psheet > :not(.wf-callout-body)', 'flex')).toBe('none');
    expect(declared('.wf-callout-body', 'overflow-y')).toBe('auto');
    expect(declared('.wf-callout-body', 'min-height')).toBe('0');
    // The first view scrolls its middle, so the foot (Leave by) stays on screen.
    expect(declared('.wf-psheet[data-view=\'first\'] .wf-psheet-body', 'overflow')).toBe('hidden');
    expect(declared('.wf-psheet[data-view=\'first\'] .wf-psheet-first', 'overflow-y')).toBe('auto');
  });

  it('fights no scroll or pan: only the grabber and head claim the touch', () => {
    expect(declared('.wf-psheet-grab', 'touch-action')).toBe('none');
    expect(declared('.wf-psheet-head', 'touch-action')).toBe('none');
    expect(declared('.wf-psheet', 'touch-action')).toBeNull();
    expect(declared('.wf-callout-body', 'touch-action')).toBeNull();
  });
});
