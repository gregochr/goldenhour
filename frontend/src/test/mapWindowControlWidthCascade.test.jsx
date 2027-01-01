import {
  describe, it, expect, afterEach,
} from 'vitest';
import { blocksText, flattenRules, readCssNoComments, topLevelBlocks } from './cssTestKit.js';

/**
 * The Map tab window control holds ONE width, so the `‹ ›` steppers do not move as the reader
 * steps through events — asserted against the real `index.css`.
 *
 * <h2>The defect this pins</h2>
 *
 * <p>`.wf-win-pill` was sized by its content under a `max-width: 260px` cap, and its content is
 * three variable-width parts: the kind chip (Sunrise / Sunset / Astro / Aurora), the day label
 * (`Today` → `Wednesday night`), and a time that is absent whenever a row's `time` is empty
 * (`mapEvents.js`'s unscored beyond-briefing filler sets `time: ''`, and a served row takes
 * `served.time || ''`). Measured in Chromium against this stylesheet's own loaded fonts, the pill
 * ranged **115.41px** ("No forecast") to **227.52px** ("Aurora · Wednesday night · 21:04") — so `›`
 * travelled up to **112px** between one click and the next, and stepping through the forecast meant
 * chasing the button with the mouse. Stepping is the whole use the pair is put to, which is what
 * makes this a defect rather than a cosmetic wobble.
 *
 * <h2>What this file can and cannot prove</h2>
 *
 * <h2>⚠️ The MECHANISM changed at map-landing L2; the invariant did not</h2>
 *
 * <p>#773 held the width constant with a fixed `width: 262px` on the pill, derived from the
 * dropdown's 334px so the two shared both edges. That worked while the pill held three parts. L2
 * adds a verdict cell and, on two windows in the whole forecast, a pick medallion — measured at up
 * to **417.47px** of reachable content — so a 262px pill would ellipse the day label, which is the
 * one thing the design says must never truncate.
 *
 * <p>The width is now a property of the FRAME rather than of the content, which is the same
 * guarantee by a different route: `.wf-map-tab .wf-map-chrome-tl` bounds the group on the right
 * (clear of the Regions / Heat-Pins / Filters cluster), `.wf-win-control` caps it at 504px, and the
 * pill fills whatever is left. At any given viewport every event renders the same width, so `›`
 * still does not move as the reader steps — and the dropdown still shares both edges, because the
 * cap is on the GROUP and the menu is `width: 100%` of it.
 *
 * <p>jsdom resolves specificity but implements no layout — `getBoundingClientRect` answers zero for
 * everything — so nothing here measures a pill, and the px figures above are browser measurements
 * this file takes on trust. What it pins is the mechanism: that the group is bounded and capped,
 * that the pill fills rather than content-sizes, that the label carries the `flex` + `overflow` pair
 * that lets it absorb the slack and clip, and that the phone rule hands the width back.
 *
 * <p>⚠️ It also cannot see `box-sizing`. That comes from Tailwind's preflight via
 * `@import "tailwindcss"` on line 1, which the slicer below never resolves — `index.css` itself
 * contains no `box-sizing` declaration at all. So "262px + 2×32 + 2×4 = 334px outer" is a browser
 * measurement, not something asserted here, and an earlier revision of this file that did assert
 * the arithmetic was removed at review: given the pill-width and stepper-width assertions it
 * reduced to `pill === 262` a second time, while its comment claimed it guarded the total.
 */

/** The classes the control's geometry lives on — the chrome box included, since L2 the bound that
 *  makes "the pill fills" mean "the pill is constant" lives there. */
const NEEDLES = ['.wf-win-pill', '.wf-win-label', '.wf-win-control', '.wf-win-step', '.wf-map-chrome-tl'];

/**
 * The media queries this stylesheet gives the window control, widest breakpoint first.
 *
 * <p>L2 added two beyond the original phone one, because the design's yield order needs two
 * intermediate steps: the medallion's WORDS are withdrawn once the group can no longer hold the
 * widest content (811), and the medallion goes entirely once the day label would start to clip
 * (389). `extractRules` concatenates every query at or below the requested width, in source order,
 * which is what the cascade resolves to.
 */
const QUERIES = ['max-width: 811px', 'max-width: 639px', 'max-width: 439px', 'max-width: 389px', 'max-width: 374px'];

/** Widths at which each viewport name resolves — only queries at or above the width apply. */
const VIEWPORT_WIDTH = { desktop: 1280, tablet: 700, phone: 390, tiny: 320 };

const readCss = () => readCssNoComments();

/**
 * The rules matching `needles`, for ONE viewport.
 *
 * <p>⚠️ The media split is the point of this helper and is why it is not
 * `mapPhoneChromeCascade.test.jsx`'s own extractor: that one concatenates the base rule and its
 * `@media` override together, so the phone declaration always wins and a DESKTOP claim cannot be
 * expressed with it at all. Here `'desktop'` takes top-level rules only and `'phone'` adds the
 * `max-width: 639px` overrides in source order, which is what the cascade resolves to once that
 * query matches. The condition itself is discarded either way: jsdom does not evaluate `@media`
 * (this suite's `matchMedia` stub always answers `matches: false`, `src/test/setup.js`), so "does
 * this query match a 390px viewport" stays a browser claim — the same split every sibling file
 * draws for `var()`.
 *
 * <p>⚠️ **This models the cascade; it does not guarantee it.** Two shapes would silently break it:
 * a rule inside `@layer` (which this file DOES contain, at `@layer base` / `@layer components`)
 * would be dropped, since only `@media` is recursed into — and Tailwind v4 gives layered rules
 * lower priority than unlayered ones regardless of specificity, which flat source-order
 * concatenation cannot represent at all; and any other matching query (`@media (min-width: …)`,
 * `@supports`, `@container`, a narrower `max-width`) would be dropped too. Neither is live today,
 * and `the slicer sees every rule there is` below is what keeps that true rather than a comment
 * anyone has to remember to re-check.
 *
 * @param {string[]} needles selector substrings to match (any one)
 * @param {'desktop'|'phone'} viewport which cascade to resolve
 * @returns {string} the concatenated rules, ready to inject
 */
function extractRules(needles, viewport) {
  const matches = (selector) => needles.some((needle) => selector.includes(needle));
  const width = VIEWPORT_WIDTH[viewport];
  expect(width, `unknown viewport "${viewport}"`).toBeTypeOf('number');
  /** Which of `QUERIES` a viewport of `width` actually matches. */
  const applies = (selector) => QUERIES.some((q) => selector.includes(q)
    && width <= Number(q.match(/(\d+)/)[1]));
  return blocksText(flattenRules(readCss(), applies).filter((b) => matches(b.selector)));
}

let cleanupFns = [];
afterEach(() => {
  for (const fn of cleanupFns) fn();
  cleanupFns = [];
});

/**
 * Injects `slice`, builds `className` under any `ancestors`, and hands back its computed style.
 *
 * <p>The ancestor chain is not optional decoration: since L2 the two declarations that bound the
 * control are written as descendant selectors scoped to the tab (`.wf-map-tab .wf-win-control`,
 * `.wf-map-tab .wf-map-chrome-tl`) so they cannot reach the frozen Plan-tab overlay. A single
 * element carrying both class names does not match a descendant selector, so a test written that
 * way reads the BASE rule and passes while asserting nothing about the scoped one — the same shape
 * `mapPhoneChromeCascade.test.jsx`'s own helper takes for the same reason.
 */
function computedStyleFor(slice, className, ancestors = []) {
  const style = document.createElement('style');
  style.textContent = slice;
  document.head.appendChild(style);
  const nodes = [...ancestors, className].map((cls) => {
    const el = document.createElement('div');
    el.className = cls;
    return el;
  });
  for (let i = 0; i < nodes.length - 1; i += 1) nodes[i].appendChild(nodes[i + 1]);
  document.body.appendChild(nodes[0]);
  cleanupFns.push(() => { style.remove(); nodes[0].remove(); });
  return getComputedStyle(nodes[nodes.length - 1]);
}

/** The tab root, the ancestor both of L2's scoped bounds hang off. */
const TAB = ['wf-map-tab'];

const PILL = ['.wf-win-pill'];
const LABEL = ['.wf-win-label'];

describe('the slicer sees every rule there is', () => {
  // Without this, the two describes below assert a cascade that merely HAPPENS to be complete.
  // A future `.wf-win-pill` rule inside `@layer components`, `@supports`, or any query other than
  // the phone one would be dropped in silence and the desktop assertions would keep passing while
  // describing a stylesheet the browser no longer resolves that way.
  it('no rule for these classes hides anywhere the desktop/phone split does not look', () => {
    const stray = [];
    for (const block of topLevelBlocks(readCss())) {
      if (!block.selector.startsWith('@')) continue;
      const nested = topLevelBlocks(block.body)
        .filter((r) => NEEDLES.some((needle) => r.selector.includes(needle)))
        // Rules gated on the Sun | Night switch never match this file's controls, which carry none; their
        // widths are measured in the browser.
        .filter((r) => !r.selector.includes(':has(.wf-sun-night)'));
      if (nested.length && !QUERIES.some((q) => block.selector.includes(q))) {
        stray.push(`${block.selector} → ${nested.map((r) => r.selector).join(', ')}`);
      }
    }
    expect(stray, `window-control rules found inside an at-rule this file ignores:\n${stray.join('\n')}`)
      .toEqual([]);
  });
});

describe('the window control is one width per frame, whatever the event says', () => {
  // ⚠️ These assert the CHAIN, not a list of values. The old file's second test existed so the
  // claim held "by construction instead of by arithmetic that a later layout change could quietly
  // invalidate", and L2's first rewrite dropped it for three value assertions — every one of which
  // stayed true while the invariant was false (measured: `›` travelled 182.58px). Each test below
  // names the link it holds and the failure that link's absence produces.

  it('link 1 — the group has a DECLARED width, so the box hugs a constant', () => {
    // Without this the shrink-to-fit box hugs the CONTENT instead, the pill is content-sized, and
    // the steppers travel with the event. Measured at 182.58px when this was only a `max-width`.
    const style = computedStyleFor(extractRules(['.wf-win-control'], 'desktop'), 'wf-win-control');
    expect(style.width).toBe('504px');
    expect(style.maxWidth).toBe('100%');
  });

  it('link 2 — the pill FILLS that width rather than taking its content\'s', () => {
    expect(computedStyleFor(extractRules(PILL, 'desktop'), 'wf-win-pill').flexGrow).toBe('1');
  });

  it('link 3 — the pill can actually shrink, which needs min-width AND overflow', () => {
    // ⚠️ The pill is NOT a scroll container by default, so its automatic minimum is its min-content
    // width and `flex-shrink` never engages — it overflows instead, under the right-hand cluster
    // where it goes dead to clicks. #773 measured `min-width: 0` as a no-op on `.wf-win-label`,
    // which IS a scroll container; that finding does not transfer to this element.
    const style = computedStyleFor(extractRules(PILL, 'desktop'), 'wf-win-pill');
    expect(style.minWidth).toBe('0px');
    expect(style.overflow).toBe('hidden');
  });

  it('link 4 — the steppers never shrink, so they cannot move under compression', () => {
    // The direct successor of the assertion #773 wrote and L2's first rewrite deleted. Drop this and
    // the steppers become content-sized under pressure and `›` moves as the reader steps, with every
    // other test in this file still green.
    const style = computedStyleFor(extractRules(['.wf-win-step'], 'desktop'), 'wf-win-step');
    expect(style.flexShrink).toBe('0');
    expect(style.width).toBe('32px');
  });

  it('link 5 — the day label grows but never shrinks, so it is the last thing to yield', () => {
    // The design's own constraint: "the day label never truncates … the medallion words and the
    // region yield instead". `flex: 1` (a 0 base) made it the FIRST to yield, all the way to zero.
    const style = computedStyleFor(extractRules(LABEL, 'desktop'), 'wf-win-label');
    expect(style.flexGrow).toBe('1');
    expect(style.flexShrink).toBe('0');
  });

  it('link 6 — the region line yields first, by cap and ellipsis', () => {
    const cell = computedStyleFor(extractRules(['.wf-win-verdict'], 'desktop'), 'wf-win-verdict');
    // The cell itself must be shrinkable for its child's cap to matter.
    expect(cell.minWidth).toBe('0px');
    const region = computedStyleFor(
      extractRules(['.wf-win-verdict'], 'desktop'), 'wf-win-verdict-region', ['wf-win-verdict'],
    );
    expect(region.maxWidth).toBe('112px');
    expect(region.textOverflow).toBe('ellipsis');
  });

  it('the box is BOUNDED but not STRETCHED — the difference is a dead strip over the map', () => {
    // ⚠️ `right` beside the existing `left` stretches this absolutely-positioned block to
    // `100% − 76px`: a transparent div at z-index 1100 across the top of the map that swallows
    // every drag begun in it, and a label-placement obstacle (`MapLabels.jsx`) three times its
    // licensed size. `max-width` bounds it while leaving it shrink-to-fit.
    const style = computedStyleFor(
      extractRules(['.wf-map-chrome-tl'], 'desktop'), 'wf-map-chrome-tl', TAB,
    );
    // Less the docked place panel's width while it is open, never under 240px. jsdom resolves the custom property's
    // 0px fallback (no panel is open here), so the computed form is the plain bound; `mapPlacePanelCascade.test.jsx`
    // pins the written `var(--wf-place-w, 0px)`.
    expect(style.maxWidth).toBe('max(100% - 76px, 240px)');
    expect(style.right).toBe('auto');
  });

  it('the tab-scoped bounds do NOT reach a control outside the tab (the frozen overlay)', () => {
    // ⚠️ The ancestor chain makes the descendant selector match; it does not prove the selector IS
    // scoped. Dropping `.wf-map-tab ` from either rule leaves every other assertion in this file
    // green while the frozen Plan-tab overlay inherits a bound written for the tab.
    const chrome = computedStyleFor(
      extractRules(['.wf-map-chrome-tl'], 'desktop'), 'wf-map-chrome-tl',
    );
    expect(chrome.maxWidth).toBe('none');
  });

  it('the menu shares both edges with the control, at every frame', () => {
    // ⚠️ No `min-width`. `min-width` beats `max-width` (CSS 2.1 §10.4), so one here disables both
    // this rule's own `max-width: calc(100vw - 32px)` and the phone rule's `max-width: none` —
    // measured, the dropdown rendered 22px past the right edge of a 320px viewport.
    const style = computedStyleFor(extractRules(['.wf-win-menu'], 'desktop'), 'wf-win-menu');
    expect(style.width).toBe('100%');
    // `auto` is jsdom's reading for "never declared", which is the assertion: no `min-width` at all.
    expect(style.minWidth).toBe('auto');
  });
});

describe('the yield order the design specifies, breakpoint by breakpoint', () => {
  it('at 811px and below the medallion words are hidden VISUALLY, not removed', () => {
    // ⚠️ `display: none` takes an element out of the accessibility tree, and the glyph beside it is
    // `aria-hidden` — so the pick would vanish from the pill's accessible name entirely while a
    // sighted reader still saw ◎/○. This project's own standards name that as a defect.
    const style = computedStyleFor(
      extractRules(['.wf-win-pick-words'], 'tablet'), 'wf-win-pick-words', TAB,
    );
    expect(style.display).not.toBe('none');
    expect(style.position).toBe('absolute');
    expect(style.clipPath).toBe('inset(50%)');
  });

  it('at 639px and below the region line goes and the word stays', () => {
    const rules = extractRules(['.wf-win-verdict'], 'phone');
    const region = computedStyleFor(rules, 'wf-win-verdict-region', ['wf-map-tab', 'wf-win-verdict']);
    const word = computedStyleFor(rules, 'wf-win-verdict-word', ['wf-map-tab', 'wf-win-verdict']);

    expect(region.display).toBe('none');
    // The verdict WORD is never withdrawn — a phone reader still gets the answer.
    expect(word.display).not.toBe('none');
  });

  it('at 389px and below the medallion leaves the layout, so the day label keeps its space', () => {
    const style = computedStyleFor(
      extractRules(['.wf-win-pick'], 'tiny'), 'wf-win-pick', ['wf-map-tab', 'wf-win-pill'],
    );
    expect(style.display).toBe('none');
  });

  it('the medallion is still present at 390px, the frame the plan measures', () => {
    const style = computedStyleFor(
      extractRules(['.wf-win-pick'], 'phone'), 'wf-win-pick', ['wf-map-tab', 'wf-win-pill'],
    );
    expect(style.display).not.toBe('none');
  });
});

describe('the phone rule hands the width back (map-tab-v2-plan.md §3 P12)', () => {
  // ⚠️ Only the declarations this change introduced are asserted here. The phone pill's
  // `min-height: 40px`, `flex: 1` and `justify-content: center` are already pinned by
  // `mapPhoneChromeCascade.test.jsx` ("the window pill grows to 40px and fills the full-width
  // control on the phone"); restating them would be two suites owning one claim.
  it('the group drops the desktop cap and the chrome box drops its bound', () => {
    // The nav cluster has moved to the bottom bar down here, so the top-left box owns the full
    // width and the control fills the row.
    expect(computedStyleFor(extractRules(['.wf-win-control'], 'phone'), 'wf-win-control', TAB).maxWidth)
      .toBe('none');
    expect(computedStyleFor(extractRules(['.wf-map-chrome-tl'], 'phone'), 'wf-map-chrome-tl', TAB).right)
      .toBe('8px');
  });

  it('the label stops growing, so there is free space left to centre', () => {
    // Dropping this reset is an invisible regression: `justify-content: center` becomes a no-op
    // the moment a child absorbs the free space, and the phone pill silently takes the desktop
    // treatment — content pushed to both edges — on a bar that asked to be centred.
    expect(computedStyleFor(extractRules(LABEL, 'phone'), 'wf-win-label').flexGrow).toBe('0');
  });
});

/**
 * The thin-sample count on a phone. Beside the word it overflowed the squeezed cell and painted over the caret
 * (seen at 393px): the cell is now a two-row grid that never shrinks below its text. jsdom lays nothing out, so this
 * pins the resolved declarations; the pixel claims were measured in Chromium.
 */
describe('the thin-sample count takes the verdict cell\'s second line on a phone', () => {
  const TAB_CELL = ['wf-map-tab'];
  const CELL = ['.wf-win-verdict'];
  const inCell = (viewport, className, cell = 'wf-win-verdict') => computedStyleFor(
    extractRules(CELL, viewport), className, [...TAB_CELL, cell],
  );

  it('the cell is a grid that never shrinks below its text, and the line box is dissolved', () => {
    const rules = extractRules(CELL, 'phone');
    const cell = computedStyleFor(rules, 'wf-win-verdict', TAB_CELL);
    expect(cell.display).toBe('inline-grid');
    expect(cell.minWidth).toBe('max-content');
    expect(inCell('phone', 'wf-win-verdict-line').display).toBe('contents');
  });

  it('puts the count on row two without its separator, and beside the scope with it when scoped', () => {
    expect(inCell('phone', 'wf-win-verdict-count').gridArea).toBe('2 / 1');
    expect(inCell('phone', 'wf-win-verdict-count-sep').display).toBe('none');
    const scoped = 'wf-win-verdict wf-win-verdict--scoped';
    expect(inCell('phone', 'wf-win-verdict-count', scoped).gridColumn).toBe('2');
    expect(inCell('phone', 'wf-win-verdict-count-sep', scoped).display).not.toBe('none');
    expect(inCell('phone', 'wf-win-verdict-sub').gridArea).toBe('2 / 1');
  });

  it('keeps desktop and tablet on the one-line form', () => {
    for (const viewport of ['desktop', 'tablet']) {
      expect(inCell(viewport, 'wf-win-verdict-line').display).not.toBe('contents');
      expect(inCell(viewport, 'wf-win-verdict-count-sep').display).not.toBe('none');
      expect(computedStyleFor(extractRules(CELL, viewport), 'wf-win-verdict', TAB_CELL).minWidth).toBe('0px');
    }
  });
});

/**
 * A counted pill keeps its medallion wherever it fits: hiding it on every counted pill would drop a sighted reader's
 * Best bet mark. Only the scoped count (the widest cell) hides it above 389px.
 */
describe('the medallion on a counted pill', () => {
  /** A pill holding a medallion and a verdict cell, as `WindowControl` nests them; returns the medallion's style. */
  function medallionStyle(viewport, { scoped }) {
    const style = document.createElement('style');
    style.textContent = extractRules(['.wf-win-pick'], viewport);
    document.head.appendChild(style);
    const root = document.createElement('div');
    root.className = 'wf-map-tab';
    root.innerHTML = `<div class="wf-win-pill"><span class="wf-win-pick"></span>
      <span class="wf-win-verdict${scoped ? ' wf-win-verdict--scoped' : ''}"><span class="wf-win-verdict-count"></span>
      </span></div>`;
    document.body.appendChild(root);
    cleanupFns.push(() => { style.remove(); root.remove(); });
    return getComputedStyle(root.querySelector('.wf-win-pick'));
  }

  it('stays visible beside an unscoped count on a 390px phone', () => {
    const style = medallionStyle('phone', { scoped: false });
    expect(style.display).not.toBe('none');
    expect(style.position).not.toBe('absolute');
  });

  it('is hidden visually, not removed, beside a scoped count', () => {
    const style = medallionStyle('phone', { scoped: true });
    expect(style.display).not.toBe('none');
    expect(style.position).toBe('absolute');
    expect(style.clipPath).toBe('inset(50%)');
  });

  it('leaves the layout below 390px, counted or not', () => {
    expect(medallionStyle('tiny', { scoped: false }).display).toBe('none');
  });

  it('is untouched on tablet, scoped or not', () => {
    expect(medallionStyle('tablet', { scoped: true }).position).not.toBe('absolute');
  });
});

/**
 * The verdict cell never shrinks, so the pill gives up spare spacing to pay for it, and the word spans both grid
 * columns. Without any of these the day label loses width again, or the word is squeezed into the count's column.
 */
describe('a phone pill with a verdict gives up its spare spacing', () => {
  /** A counted, scoped pill as `WindowControl` nests it; returns the computed style of the queried element. */
  function inPill(viewport, selector, { scoped = true } = {}) {
    const style = document.createElement('style');
    style.textContent = extractRules(['.wf-win-pill', '.wf-win-verdict', '.wf-win-label', '.wf-hc-sun'], viewport);
    document.head.appendChild(style);
    const root = document.createElement('div');
    root.className = 'wf-map-tab';
    root.innerHTML = `<div class="wf-win-pill"><span class="wf-hc-sun"></span><span class="wf-win-label"></span>
      <span class="wf-win-verdict${scoped ? ' wf-win-verdict--scoped' : ''}"><b class="wf-win-verdict-word"></b>
      <span class="wf-win-verdict-count"></span></span></div>`;
    document.body.appendChild(root);
    cleanupFns.push(() => { style.remove(); root.remove(); });
    return getComputedStyle(root.querySelector(selector));
  }

  it('tightens the gap, the padding, the chip and the cell divider at 390px', () => {
    const pill = inPill('phone', '.wf-win-pill', { scoped: false });
    expect(pill.gap).toBe('4px');
    expect(pill.paddingLeft).toBe('8px');
    expect(inPill('phone', '.wf-hc-sun').paddingLeft).toBe('3px');
    const cell = inPill('phone', '.wf-win-verdict', { scoped: false });
    expect(cell.paddingLeft).toBe('0px');
    expect(cell.borderLeftStyle).toBe('none');
  });

  it('tightens further below 390px', () => {
    const pill = inPill('tiny', '.wf-win-pill', { scoped: false });
    expect(pill.gap).toBe('3px');
    expect(pill.paddingLeft).toBe('6px');
  });

  it('spans the word over both columns', () => {
    expect(inPill('phone', '.wf-win-verdict-word').gridArea).toBe('1 / 1 / auto / -1');
  });

  it('lets the chip clip only after the label below 390px, on a scoped counted pill', () => {
    // Phone first: an injected sheet stays in the document until the test ends.
    expect(inPill('phone', '.wf-win-label').flexShrink).not.toBe('999');
    expect(inPill('tiny', '.wf-hc-sun').flexShrink).toBe('1');
    expect(inPill('tiny', '.wf-win-label').flexShrink).toBe('999');
  });
});

/**
 * Sunrise or sunset on the pill (WindowControl): the glyph at every width, the word wherever there is room for it whole,
 * which is every layout but the phone's. Its width is the frame's, measured in `night-header.spec.js`.
 */
describe('sunrise or sunset on the pill', () => {
  const inPill = (viewport, needle) => computedStyleFor(
    extractRules([needle], viewport), needle.slice(1), ['wf-win-pill'],
  );

  it('draws the word after the day everywhere but the phone', () => {
    expect(inPill('desktop', '.wf-win-kind').display).not.toBe('none');
    expect(inPill('tablet', '.wf-win-kind').display).not.toBe('none');
    expect(inPill('phone', '.wf-win-kind').display).toBe('none');
  });

  it('draws the phone\'s own line only on the phone', () => {
    expect(inPill('desktop', '.wf-win-kindline').display).toBe('none');
    expect(inPill('tablet', '.wf-win-kindline').display).toBe('none');
    expect(inPill('phone', '.wf-win-kindline').display).toBe('block');
  });

  it('stacks the word over the time on the phone, the past tag beside the time', () => {
    const blocksFor = (viewport) => extractRules(['.wf-win-kindline'], viewport);
    expect(blocksFor('phone')).toContain("grid-template-areas: 'sun word chev' 'sun time chev'");
    expect(blocksFor('phone')).toContain("grid-template-areas: 'sun word word chev' 'sun time past chev'");
    expect(blocksFor('desktop')).not.toContain('grid-template-areas');
  });

  it('gives a past window\'s glyph up under 440px', () => {
    const narrow = topLevelBlocks(readCss()).find((b) => b.selector === '@media (max-width: 439px)'
      && b.body.includes('wf-win-kindline'));
    expect(narrow.body).toContain(':has(.wf-win-past) .wf-win-sun { display: none; }');
  });

  it('gives up the glyph, never the word, under 375px', () => {
    const narrow = topLevelBlocks(readCss()).find((b) => b.selector === '@media (max-width: 374px)');
    expect(narrow.body).toContain('.wf-win-sun { display: none; }');
    expect(narrow.body).not.toMatch(/wf-win-kindline \{[^}]*display: none/);
  });

  it('sizes the glyph against the time, on every layout', () => {
    for (const viewport of ['desktop', 'phone']) {
      const style = inPill(viewport, '.wf-win-sun');
      expect(style.width).toBe('16px');
      expect(style.marginRight).toBe('-3px');
    }
  });
});

describe('the Day | Night switch is two equal segments', () => {
  it('is a two-column grid that never stretches or shrinks', () => {
    const blocks = flattenRules(readCss(), () => false).filter((b) => b.selector === '.wf-sun-night');
    const style = computedStyleFor(blocksText(blocks), 'wf-sun-night');
    expect(style.display).toBe('grid');
    expect(style.gridTemplateColumns).toBe('1fr 1fr');
    expect(style.minWidth).toBe('auto');
  });

  it('gives the pill\'s verdict region and count back before the pick medallion', () => {
    const containers = topLevelBlocks(readCss()).filter((b) => b.selector.startsWith('@container wf-window-slot'));
    const hiddenAt = (needle) => containers
      .filter((b) => topLevelBlocks(b.body).some((r) => r.selector.includes(needle)))
      .map((b) => b.selector);
    expect(hiddenAt('.wf-win-pick')).toEqual(['@container wf-window-slot (max-width: 639px)']);
    expect(hiddenAt('.wf-win-verdict-region')).toEqual(['@container wf-window-slot (max-width: 559px)']);
    expect(hiddenAt('.wf-win-verdict-count')).toEqual(['@container wf-window-slot (max-width: 559px)']);
  });
});
