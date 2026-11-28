import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  describe, it, expect, beforeAll, afterAll,
} from 'vitest';

/**
 * The Map tab's full-frame chrome z-ladder (map-tab-v2-plan.md §3 P7), asserted against the REAL
 * `index.css` — the same slicer `basemapDressCascade.test.jsx`/`movementToneCascade.test.jsx` use,
 * for the same reason: the suite runs with `css: false` (`vite.config.js`), so nothing else in it
 * resolves what a class actually paints, and a swapped or dropped `z-index` would leave every
 * component test (which only checks the class NAME reached the right element) green.
 *
 * <h2>Scope: what the ladder can assert TODAY</h2>
 *
 * <p>The design bundle's full ladder is heat 410 / selection ring 415 / labels 420 / chrome 1100 /
 * callout 1350 / tooltip 1400 / menus 1500. Four tiers are built as of P12 — CHROME (the window
 * control's `.wf-map-chrome-tl`, the Heat/Pins + Filters cluster's `.wf-map-chrome-tr`, the counts
 * footer's `.wf-map-counts-footer`, and P10's own Legend chip wrapper `.wf-map-chrome-bl`), CALLOUT
 * (`.wf-selmk`/`.wf-callout`, map-tab-v2-plan.md §3 P9), TOOLTIP (`.wf-maplab-tip`, P8's desktop
 * hover card, joined at P12) and MENUS (`.wf-win-menu`, `.wf-filters-panel`, and P10's
 * `.wf-legend-panel`) — so this file asserts every relation the plan states in one sentence: "menus
 * must beat the callout" and "menus > tooltip > callout > chrome" (P12's own restatement), the
 * latter only meaningful once the callout beats chrome (the ordering it exists to sit above).
 *
 * <p>⚠️ The ring/callout do NOT sit at the bundle's own 415/1350 relative to labels — they are
 * ABOVE this app's real label pane (650, a Leaflet pane set in JS, not a class this slicer can
 * reach) rather than below it, a documented divergence (`MapCallout.jsx`'s own class doc) from a
 * bundle that assumed no real Leaflet marker ever painted under its label layer at all. What this
 * file CAN and does assert is the callout's position relative to chrome and menus, both of which
 * are real CSS classes.
 *
 * <p>⚠️ The heat FIELD's own pane (`MapHeatLayer.jsx`'s `HEAT_PANE_Z`) is deliberately NOT
 * renumbered to the bundle's 410 by this phase — it is pinned at 350 for a Leaflet-pane-ordering
 * reason unrelated to this ladder (between Leaflet's own tile pane at 200 and its marker pane), and
 * 350 already sits far enough below 1100 that the relation this file cares about is untouched by
 * whichever literal it carries. Re-tuning it to exactly 410 is a P8/P9 question, not P7's.
 *
 * <p>⚠️ LABELS shipped in P8 at 650, not the bundle's 420 (PR #733 review — the bundle's prototype
 * assumed a heat view with no markers ever rendering below the label layer, and this app keeps
 * Leaflet's real markers mounted in its built-in `markerPane` at z600, on the same projected points
 * as the chips, so labels have to clear THAT pane and not merely the heat canvas. The reason
 * originally given here — that the app "fades them back to full opacity and interactivity past the
 * zoom handover" — no longer holds: `MapHeatLayer` hides those panes unconditionally now. They are
 * still restored on unmount and mounted in the Plan overlay, which has no field, which is why 650
 * stays). That z-index is set directly in JS on the Leaflet pane (`MapLabels.jsx`'s
 * `LABEL_PANE_Z`) rather than through a CSS rule on a class, so — like the heat field's own pane
 * above — it has nothing for this file's slicer to extract and stays untested HERE by construction;
 * `MapLabels.test.jsx` pins the numeric value and its relation to Leaflet's marker/popup panes
 * directly against the rendered pane element instead.
 */

const CSS_PATH = resolve(process.cwd(), 'src/index.css');

/**
 * Every rule in `index.css` whose selector contains {@code needle}, in source order — the same
 * brace-depth-aware slicer as the sibling cascade files, so a rule inside an `@media` block cannot
 * be silently re-associated with the wrong selector.
 *
 * @param {string} needle substring the selector must contain
 * @returns {string} the concatenated rules, ready to inject
 */
function sliceRules(needle) {
  expect(existsSync(CSS_PATH), `index.css not found at ${CSS_PATH} — run vitest from frontend/`).toBe(true);
  const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  let selectorStart = 0;
  let depth = 0;
  let blockStart = -1;
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === '{') {
      depth += 1;
      if (depth === 1) blockStart = i;
    } else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        const selector = css.slice(selectorStart, blockStart).trim();
        if (selector.includes(needle)) rules.push(`${selector} ${css.slice(blockStart, i + 1)}`);
        selectorStart = i + 1;
      }
    }
  }
  return rules.join('\n');
}

// `wf-map-tide-strip` joined at T6 (tide-window-plan.md T6 #8) — the tide strip is a plain flex
// child of `.wf-map-chrome-bl`, never separately `position: absolute` in the real DOM (it inherits
// the wrapper's stacking context by flex order alone, §4 #6), but it declares the SAME chrome-tier
// `z-index: 1100` directly on itself so this file's isolated-element probe reads it correctly too.
// `wf-topic-strip` joined at hot-topics-by-day M2 - the four-day strip is the tide strip's sibling in the
// same flex column and declares the same chrome-tier `z-index: 1100` on itself for the same reason.
const CHROME_CLASSES = [
  'wf-map-chrome-tl', 'wf-map-chrome-tr', 'wf-map-chrome-bl', 'wf-map-counts-footer',
  'wf-map-tide-strip', 'wf-topic-strip',
];
// `wf-place-panel` joined with the docked place panel (map-place-panel-plan.md K1): the same 1350 rung as the card.
const CALLOUT_CLASSES = ['wf-selmk', 'wf-callout', 'wf-place-panel'];
// `wf-legend-panel` joined at P10 (map-tab-v2-plan.md §3 P10) — the Legend popover must beat chrome
// and the callout exactly like the window/filters menus do; it is the same popover-exclusivity
// group (`openMapMenu`), just opening from the bottom-left chip rather than the top row.
const MENU_CLASSES = ['wf-win-menu', 'wf-filters-panel', 'wf-legend-panel'];
// `wf-maplab-tip` joined at P12 (map-tab-v2-plan.md §3 P12) — `MapLabels.jsx`'s desktop hover
// tooltip, shipped at P8 with the ladder's reserved 1400 but never asserted here until P12's own
// z-relation sweep asked for the full "menus > tooltip > callout > chrome" chain.
const TOOLTIP_CLASSES = ['wf-maplab-tip'];
// The phone peek sheet (map-mobile-sheet-plan.md §3 M2 task 1) — an EXPLICIT rung of its own,
// `1120`, above every chrome tier member (1100) and below the menus tier (1500, which the
// drilldown panels this rung must never outrank also share): never the design prototype's `520`,
// which would let a chip or a popup paint OVER an open sheet.
const PEEK_SHEET_CLASSES = ['wf-map-peek'];

let styleEl;
beforeAll(() => {
  const slice = [
    ...CHROME_CLASSES, ...CALLOUT_CLASSES, ...TOOLTIP_CLASSES, ...MENU_CLASSES, ...PEEK_SHEET_CLASSES,
  ].map((cls) => sliceRules(`.${cls}`)).join('\n');
  // Fail loudly rather than silently injecting nothing — a no-match extraction would leave every
  // probe element's z-index as `auto` and the ">" assertions below would pass for the wrong
  // reason (`auto` compares as `NaN` against a number, and `NaN > NaN` is false — so this guard
  // is what stands between a real pass and a silently-skipped one).
  for (const cls of [
    ...CHROME_CLASSES, ...CALLOUT_CLASSES, ...TOOLTIP_CLASSES, ...MENU_CLASSES, ...PEEK_SHEET_CLASSES,
  ]) {
    expect(slice, `no rule found for .${cls} in index.css`).toContain(`.${cls} {`);
  }
  styleEl = document.createElement('style');
  styleEl.textContent = slice;
  document.head.appendChild(styleEl);
});
afterAll(() => styleEl?.remove());

function zIndexOf(className) {
  const el = document.createElement('div');
  el.className = className;
  document.body.appendChild(el);
  const z = Number(getComputedStyle(el).zIndex);
  el.remove();
  return z;
}

describe('the Map tab\'s full-frame chrome z-ladder (map-tab-v2-plan.md §3 P7)', () => {
  it.each(CHROME_CLASSES)('.%s sits at the chrome tier (1100)', (cls) => {
    expect(zIndexOf(cls)).toBe(1100);
  });

  it.each(MENU_CLASSES)('.%s sits at the menus tier (1500)', (cls) => {
    expect(zIndexOf(cls)).toBe(1500);
  });

  it.each(MENU_CLASSES)('.%s (menus) beats every chrome chip — a menu must never paint under a sibling', (menuCls) => {
    const menuZ = zIndexOf(menuCls);
    for (const chromeCls of CHROME_CLASSES) {
      expect(menuZ).toBeGreaterThan(zIndexOf(chromeCls));
    }
  });

  it.each(PEEK_SHEET_CLASSES)('.%s (the phone peek sheet) sits at its OWN explicit rung, 1120 — never the prototype\'s 520', (cls) => {
    expect(zIndexOf(cls)).toBe(1120);
  });

  it.each(PEEK_SHEET_CLASSES)('.%s beats every chrome chip — chips and popups must never paint over an open sheet', (peekCls) => {
    const peekZ = zIndexOf(peekCls);
    for (const chromeCls of CHROME_CLASSES) {
      expect(peekZ).toBeGreaterThan(zIndexOf(chromeCls));
    }
  });

  it.each(PEEK_SHEET_CLASSES)('.%s never outranks a menu — the drilldown panels\' own rung stays above it', (peekCls) => {
    const peekZ = zIndexOf(peekCls);
    for (const menuCls of MENU_CLASSES) {
      expect(peekZ).toBeLessThan(zIndexOf(menuCls));
    }
  });

  it('the window control\'s dropdown and the filters panel share one tier, so neither wins over the other by accident', () => {
    expect(zIndexOf('wf-win-menu')).toBe(zIndexOf('wf-filters-panel'));
  });

  it.each(CALLOUT_CLASSES)('.%s (the selection ring/callout) beats every chrome chip (map-tab-v2-plan.md §3 P9)', (calloutCls) => {
    const calloutZ = zIndexOf(calloutCls);
    for (const chromeCls of CHROME_CLASSES) {
      expect(calloutZ).toBeGreaterThan(zIndexOf(chromeCls));
    }
  });

  it.each(MENU_CLASSES)('.%s (menus) beats the callout — a menu must never paint under a card behind it', (menuCls) => {
    const menuZ = zIndexOf(menuCls);
    for (const calloutCls of CALLOUT_CLASSES) {
      expect(menuZ).toBeGreaterThan(zIndexOf(calloutCls));
    }
  });

  it('the callout card sits above its own selection ring', () => {
    expect(zIndexOf('wf-callout')).toBeGreaterThan(zIndexOf('wf-selmk'));
  });

  it('the docked place panel sits on the card\'s own rung, above its ring and the drilldown panels', () => {
    expect(zIndexOf('wf-place-panel')).toBe(zIndexOf('wf-callout'));
    expect(zIndexOf('wf-place-panel')).toBeGreaterThan(zIndexOf('wf-selmk'));
  });

  // ── The tooltip tier, joined at P12 (map-tab-v2-plan.md §3 P12's "menus > tooltip > callout >
  // chrome" sweep) — the one tier the class doc above used to record as "still without a selector
  // here".
  it.each(TOOLTIP_CLASSES)('.%s (the desktop hover tooltip) sits at the tooltip tier (1400)', (cls) => {
    expect(zIndexOf(cls)).toBe(1400);
  });

  it.each(TOOLTIP_CLASSES)('.%s (tooltip) beats every chrome chip', (tipCls) => {
    const tipZ = zIndexOf(tipCls);
    for (const chromeCls of CHROME_CLASSES) {
      expect(tipZ).toBeGreaterThan(zIndexOf(chromeCls));
    }
  });

  it.each(TOOLTIP_CLASSES)('.%s (tooltip) beats the callout — "menus > tooltip > callout > chrome"', (tipCls) => {
    const tipZ = zIndexOf(tipCls);
    for (const calloutCls of CALLOUT_CLASSES) {
      expect(tipZ).toBeGreaterThan(zIndexOf(calloutCls));
    }
  });

  it.each(MENU_CLASSES)('.%s (menus) beats the tooltip — a menu must never paint under a hover card', (menuCls) => {
    const menuZ = zIndexOf(menuCls);
    for (const tipCls of TOOLTIP_CLASSES) {
      expect(menuZ).toBeGreaterThan(zIndexOf(tipCls));
    }
  });
});

/**
 * The bottom-CENTRE counts footer used to be lifted by a `--tsh` CSS rule whenever the tide strip
 * was on (tide-window-plan.md T6 #6). That rule is gone: `MapView` lifts it by measurement, only
 * where it overlaps the bottom-left stack (see `MapViewTopicStrip.test.jsx`). `css: false` means
 * jsdom has no `var()` support, so this asserts the RAW rule text.
 */
describe('the counts footer is a quiet caption that no CSS rule lifts (map-counts-footer-quieter)', () => {
  const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('no rule lifts the footer by `--tsh`: MapView moves it by measurement, only where it overlaps the stack', () => {
    expect(css).not.toMatch(/wf-tide-strip-on\s+\.wf-map-counts-footer/);
  });

  it('the base rule carries no border and no panel background, only a halo from the page ground', () => {
    const start = css.indexOf('\n.wf-map-counts-footer {');
    const body = css.slice(start, css.indexOf('}', start));
    expect(body).not.toMatch(/border/);
    expect(body).not.toMatch(/background/);
    expect(body).not.toMatch(/plex-panel/);
    expect(body).toMatch(/text-shadow:[^;]*var\(--color-plex-bg\)/);
    expect(body).toMatch(/[^-]color:\s*var\(--color-plex-text\);/);
  });
});
