import { describe, it, expect } from 'vitest';
import { SHEET_FIRST_VIEW_MIN, SHEET_FIRST_VIEW_SHARE } from '../utils/placeSheet.js';
import { readAppCss } from './appCss.js';
import { RULES } from './cssRuleKit.js';

/**
 * The place card's written why and the phone sheet's two views, asserted against the REAL `index.css`.
 *
 * <p>jsdom implements no layout, so nothing else resolves what a class paints: this pins the declarations. It proves
 * the rules are WRITTEN as intended, not that Chrome honours them (the browser half is a measurement, on the PR).
 */


/** `index.css` with comments stripped, so a value quoted in prose can never satisfy a test. */
function css() {
  return readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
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
  const floor = `var(--wf-psheet-roomy, ${SHEET_FIRST_VIEW_MIN}px)`;
  const share = `${Math.round(SHEET_FIRST_VIEW_SHARE * 100)}%`;

  it('caps the first view at the share utils/placeSheet.js states, and the full view under the window control', () => {
    expect(declared('.wf-psheet', 'max-height')).toBe(`max(${share}, ${floor})`);
    expect(declared('.wf-psheet[data-view=\'full\']', 'max-height'))
      .toBe(`max(calc(100% - var(--psh, 74px) - var(--wf-chrome-tl-h, 44px) - 20px), ${share}, ${floor})`);
    expect(declared('.wf-psheet', 'bottom')).toBe('var(--psh, 74px)');
  });

  it('never caps the full view under the first: every cap the first view has, the full view has too', () => {
    const caps = declared('.wf-psheet', 'max-height').slice('max('.length, -1);
    expect(declared('.wf-psheet[data-view=\'full\']', 'max-height').endsWith(`, ${caps})`)).toBe(true);
  });

  it('raises the floor, in both views, only where a warning or a why sits under the Pro words', () => {
    const rules = RULES.filter((r) => /--wf-psheet-roomy:/.test(r.body));
    expect(rules.map((r) => [r.selector, r.body.trim(), r.media])).toEqual([[
      '.wf-psheet:where(:not([data-compact]):has([data-testid="map-callout-scores"])):has(:where(.wf-psheet-first) '
        + ':is([data-testid="map-callout-warnings"], [data-testid="map-callout-reason"], [data-testid="map-callout-bestbet"]))',
      '--wf-psheet-roomy: 380px;', [],
    ]]);
  });

  it('leaves the split shape\'s floors alone: there the fold wins', () => {
    const floors = RULES.filter((r) => /--wf-split-floor:/.test(r.body))
      .map((r) => /--wf-split-floor:\s*([^;]+);/.exec(r.body)[1]);
    expect(floors).toEqual(['300px', `${SHEET_FIRST_VIEW_MIN}px`]);
  });

  it('tightens a short sheet whatever its window holds, so the window row stays put between windows', () => {
    const tight = RULES.filter((r) => r.selector.includes('.wf-psheet[data-tight]'));
    expect(tight.length).toBeGreaterThan(0);
    expect(tight.filter((r) => r.selector.includes(':has('))).toEqual([]);
    // Without `:has` they are light, so the content-keyed gap they follow must weigh nothing to lose to them.
    expect(RULES.filter((r) => /^\.wf-psheet:is\(\[data-compact\]/.test(r.selector))).toEqual([]);
  });

  it('puts the squeeze on the body alone, which is always rendered', () => {
    expect(declared('.wf-psheet > :not(.wf-callout-body)', 'flex')).toBe('none');
    expect(declared('.wf-callout-body', 'overflow-y')).toBe('auto');
    expect(declared('.wf-callout-body', 'min-height')).toBe('0');
    // The first view scrolls its middle, so the pinned action stays on screen. The body itself stays a scroller
    // (getting-there-placement-plan.md §3: nothing may clip out of reach at 200% text).
    expect(declared('.wf-psheet[data-view=\'first\'] .wf-psheet-first', 'overflow-y')).toBe('auto');
  });

  it('is one tree in both views: no box round the blocks in the first, their scroller in the full one', () => {
    expect(declared('.wf-psheet-scroll', 'display')).toBe('contents');
    expect(declared('.wf-psheet[data-view=\'full\'] .wf-psheet-scroll', 'flex')).toBe('1 1 auto');
    expect(declared('.wf-psheet[data-view=\'full\'] .wf-psheet-scroll', 'overflow-y')).toBe('auto');
    expect(declared('.wf-psheet[data-view=\'full\'] .wf-psheet-scroll', 'min-height')).toBe('88px');
    // A live window's foot, the toggle row alone, keeps its whole height at any text size.
    expect(declared('.wf-psheet[data-view=\'first\'] .wf-psheet-foot:has(> .wf-psheet-morerow:only-child)', 'flex-shrink'))
      .toBe('0');
    // The rating and toggle block never shrinks below the toggle's 44px.
    expect(declared('.wf-psheet[data-view=\'first\'] .wf-psheet-foot', 'min-height')).toBe('44px');
  });

  it('passes a swipe on from the inner scrollers to the body, which alone contains it for the map', () => {
    expect(declared('.wf-callout-body', 'overscroll-behavior')).toBe('contain');
    ['full\'] .wf-psheet-scroll', 'first\'] .wf-psheet-first', 'first\'] .wf-psheet-foot'].forEach((tail) => {
      expect(declared(`.wf-psheet[data-view='${tail}`, 'overscroll-behavior')).toBeNull();
    });
  });

  it('fights no scroll or pan: only the grabber and head claim the touch', () => {
    expect(declared('.wf-psheet-grab', 'touch-action')).toBe('none');
    expect(declared('.wf-psheet-head', 'touch-action')).toBe('none');
    expect(declared('.wf-psheet', 'touch-action')).toBeNull();
    expect(declared('.wf-callout-body', 'touch-action')).toBeNull();
  });
});
