import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  describe, it, expect, afterEach,
} from 'vitest';

/**
 * The Map tab's PHONE chrome (map-tab-v2-plan.md §3 P12, `docs/design/map-tab-v2/README.md`
 * "Responsive" table), asserted against the REAL `index.css` — the same slicer family as
 * `mapChromeZLadderCascade.test.jsx`/`mapChipFlipCascade.test.jsx`, extended to reach INSIDE
 * `@media` blocks.
 *
 * <h2>Why this slicer is not the sibling files' slicer</h2>
 *
 * <p>The existing brace-depth scanner only ever inspects TOP-LEVEL blocks: for a rule nested
 * inside `@media (max-width: 639px) { .foo { ... } }`, the depth-0→1→0 transition it tracks fires
 * on the `@media` block's OWN braces, and the "selector" it reads back is the literal text
 * `@media (max-width: 639px)` — which never contains a class needle, so the whole block (and every
 * rule inside it) is silently skipped. That is fine for the sibling files, which slice rules that
 * live at the top level. Every rule this file cares about lives one level deeper.
 *
 * <p>{@link sliceTopLevelBlocks} is the same scanner, factored so it can be applied a SECOND time
 * to a media block's own inner text — recursion, not a new algorithm. The media condition itself
 * is discarded on purpose: jsdom does not evaluate `@media` (this suite's `matchMedia` stub always
 * answers `matches: false`, `src/test/setup.js`), so "does this query match a 390px viewport" stays
 * a browser claim exactly as the sibling files' own doc comments say for `var()`. What IS testable,
 * and what this file tests, is "which declaration wins once the query is satisfied" — the same
 * split the jsdom-cascade technique draws everywhere else, applied one level deeper.
 */

const CSS_PATH = resolve(process.cwd(), 'src/index.css');

/**
 * Every TOP-LEVEL block in `css` — `{selector, bodyInner}` pairs, in source order. A block whose
 * selector is an `@media` rule carries its nested rules verbatim in `bodyInner`, unparsed; the
 * caller decides whether to recurse.
 *
 * @param {string} css
 * @returns {Array<{selector: string, bodyInner: string}>}
 */
function sliceTopLevelBlocks(css) {
  const blocks = [];
  let depth = 0;
  let selectorStart = 0;
  let blockStart = -1;
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === '{') {
      depth += 1;
      if (depth === 1) blockStart = i;
    } else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        blocks.push({
          selector: css.slice(selectorStart, blockStart).trim(),
          bodyInner: css.slice(blockStart + 1, i),
        });
        selectorStart = i + 1;
      }
    }
  }
  return blocks;
}

/**
 * Every rule in `index.css` whose selector contains ANY of {@code needles} — top-level OR one
 * level inside an `@media` block, the latter with its media wrapper stripped (see the class doc).
 * Concatenated in SOURCE order, which is what makes the result behaviourally equivalent to "what
 * the cascade resolves to once the query matches": a media-scoped rule cascades exactly like an
 * unconditional one at the same source position once its condition is true.
 *
 * <p>⚠️ Takes every needle in ONE pass rather than letting a caller concatenate two separate
 * single-needle calls — a rule that matches BOTH needles (`.wf-seg-btn, .wf-filters-chip-
 * btn { min-height: 32px }` would match both `.wf-seg-btn` and `.wf-filters-chip-btn`) would
 * otherwise be extracted and injected TWICE, the second copy landing after a later single-needle
 * override and silently winning the cascade for the wrong reason — caught by this file's own first
 * run, which read `.wf-filters-chip-btn` as 32px instead of its real 30px.
 *
 * @param {string|string[]} needles substring(s) the selector must contain at least one of
 * @returns {string} the concatenated rules, ready to inject
 */
function extractRulesIncludingMedia(needles) {
  expect(existsSync(CSS_PATH), `index.css not found at ${CSS_PATH} — run vitest from frontend/`).toBe(true);
  const list = Array.isArray(needles) ? needles : [needles];
  const matches = (selector) => list.some((needle) => selector.includes(needle));
  const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  for (const block of sliceTopLevelBlocks(css)) {
    if (block.selector.startsWith('@media')) {
      for (const nested of sliceTopLevelBlocks(block.bodyInner)) {
        if (matches(nested.selector)) {
          rules.push(`${nested.selector} {${nested.bodyInner}}`);
        }
      }
    } else if (matches(block.selector)) {
      rules.push(`${block.selector} {${block.bodyInner}}`);
    }
  }
  return rules.join('\n');
}

/** Injects `slice` into a fresh `<style>` tag; returns a cleanup function. */
function inject(slice) {
  const el = document.createElement('style');
  el.textContent = slice;
  document.head.appendChild(el);
  return () => el.remove();
}

/**
 * The peek sheet's RESTING height (`utils/askPeek.js`'s `peekRestingHeight`; `MapView` writes it inline as
 * `--psh`). There is ONE since C2 (map-mobile-compact-plan.md D-4): the Ask row left the sheet and the
 * minimised answer's line takes the buttons' place, so 126 and 112 are gone. Every rule that clears the
 * sheet reads `var(--psh, 74px)` — and jsdom resolves no `var()` (the sibling files' own note), so what a
 * rule comes to is stated by substituting the figure, in the one place the cascade would.
 */
const RESTING_HEIGHTS = [74];

/** `slice` with every `var(--psh, 74px)` replaced by `px` — a custom property jsdom cannot resolve. */
function atPsh(slice, px) {
  return slice.replace(/var\(--psh,\s*74px\)/g, `${px}px`);
}

let cleanupFns = [];
afterEach(() => {
  for (const fn of cleanupFns) fn();
  cleanupFns = [];
});

/**
 * Builds `className` on a real element, optionally nested under one or more ancestor class names
 * (outermost first) — the phone chrome rules are all `.wf-map-tab .foo` descendant selectors, so
 * the ancestor has to exist for them to match at all.
 *
 * @param {string} className the element under test
 * @param {string[]} [ancestors] ancestor class names, outermost first
 * @returns {CSSStyleDeclaration}
 */
function computedStyleFor(className, ancestors = []) {
  const nodes = [...ancestors, className].map((cls) => {
    const el = document.createElement('div');
    el.className = cls;
    return el;
  });
  for (let i = 0; i < nodes.length - 1; i += 1) nodes[i].appendChild(nodes[i + 1]);
  document.body.appendChild(nodes[0]);
  cleanupFns.push(() => nodes[0].remove());
  return getComputedStyle(nodes[nodes.length - 1]);
}

describe('phone touch targets — the README minima (30px chips · 32px segments · 40px mobile pills)', () => {
  it('a chip button (.wf-filters-chip-btn) sits at 30px; the segmented control it shares is the controls token', () => {
    const slice = extractRulesIncludingMedia(['.wf-filters-chip-btn', '.wf-seg-btn']);
    expect(slice).toContain('min-height: 30px');
    expect(slice).toContain('min-height: var(--h-ctl)');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('wf-filters-chip-btn').minHeight).toBe('30px');
    } finally {
      cleanup();
    }
  });

  it('the window pill grows to 40px and fills the full-width control on the phone', () => {
    const slice = extractRulesIncludingMedia('.wf-win-pill');
    expect(slice).toContain('min-height: 40px');
    expect(slice).toContain('flex: 1');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-win-pill');
      expect(style.minHeight).toBe('40px');
      expect(style.flexGrow).toBe('1');
      expect(style.justifyContent).toBe('center');
    } finally {
      cleanup();
    }
  });

  it('the window steppers grow to a 40px-tall touch target on the phone, staying 36px wide', () => {
    const slice = extractRulesIncludingMedia('.wf-win-step');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-win-step');
      expect(style.width).toBe('36px');
      expect(style.height).toBe('40px');
    } finally {
      cleanup();
    }
  });

  it('the Regions and Filters chips both reach 40px on the phone (the same pill family as the window control)', () => {
    const slice = extractRulesIncludingMedia(['.wf-jump-chip', '.wf-filters-chip']);
    expect(slice).toContain('.wf-jump-chip');
    expect(slice).toContain('.wf-filters-chip');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('wf-jump-chip').minHeight).toBe('40px');
      expect(computedStyleFor('wf-filters-chip').minHeight).toBe('40px');
    } finally {
      cleanup();
    }
  });
});

describe('the phone chrome re-arrangement is scoped to `.wf-map-tab` (map-tab-v2-plan.md §3 P12)', () => {
  it('the window control box spans the frame edge-to-edge, replacing its desktop left-clearance', () => {
    const slice = extractRulesIncludingMedia('.wf-map-chrome-tl');
    expect(slice).toContain('.wf-map-tab .wf-map-chrome-tl');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-map-chrome-tl', ['wf-map-tab']);
      expect(style.left).toBe('8px');
      expect(style.right).toBe('8px');
    } finally {
      cleanup();
    }
  });

  it('is a NO-OP without the `.wf-map-tab` ancestor — the overlay must not pick this up', () => {
    const slice = extractRulesIncludingMedia('.wf-map-chrome-tl');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-map-chrome-tl');
      // The base (non-media, non-`.wf-map-tab`) rule sets `left: 60px` and no `right` at all —
      // this pins that the descendant-scoped mobile rule cannot reach an element with no
      // `.wf-map-tab` ancestor, which is exactly the shape the retired Plan-tab overlay had
      // (it never carried that class).
      expect(style.left).toBe('60px');
      expect(style.right).toBe('auto');
    } finally {
      cleanup();
    }
  });

  it('Regions / Heat-Pins / Filters becomes a bottom bar — row direction, space-between, off the bottom edge', () => {
    const slice = extractRulesIncludingMedia('.wf-map-chrome-tr');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-map-chrome-tr', ['wf-map-tab']);
      expect(style.flexDirection).toBe('row');
      expect(style.justifyContent).toBe('space-between');
      expect(style.bottom).toBe('8px');
    } finally {
      cleanup();
    }
  });

  it('the bar\'s three segments share it equally (flex: 1)', () => {
    const slice = extractRulesIncludingMedia('.wf-map-chrome-tr');
    const cleanup = inject(slice);
    try {
      // `.wf-map-chrome-tr > *` needs a REAL child, not merely the descendant chain
      // `computedStyleFor` builds (which nests one level per name, not siblings under one parent).
      const root = document.createElement('div');
      root.className = 'wf-map-tab';
      const bar = document.createElement('div');
      bar.className = 'wf-map-chrome-tr';
      const segment = document.createElement('div');
      bar.appendChild(segment);
      root.appendChild(bar);
      document.body.appendChild(root);
      cleanupFns.push(() => root.remove());
      expect(getComputedStyle(segment).flexGrow).toBe('1');
    } finally {
      cleanup();
    }
  });

  it('⚠️ M2 (map-mobile-sheet-plan.md §3 M2 task 8): the counts footer has no phone home at all now — unconditionally `sr-only`-clipped, not merely lifted', () => {
    // Withdrawn from the lifted stack entirely (plan §4 #10, §6 Q3 — "hidden until asked"), not
    // given a new row in it: with the bar gone there is nowhere left for its "N of M shown" line
    // to stand without either colliding with the peek sheet or duplicating a count the sheet's own
    // Layers section states nowhere yet. Kept in the accessibility tree via the SAME `sr-only`
    // clip the tide-strip-on case used to apply CONDITIONALLY (below) — now unconditional, since
    // the footer has nothing to be conditional ON any more.
    const slice = extractRulesIncludingMedia(['.wf-map-counts-footer', '.wf-map-counts-second']);
    expect(slice).toContain('.wf-map-tab .wf-map-counts-second');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-map-counts-footer', ['wf-map-tab']);
      expect(style.position).toBe('absolute');
      expect(style.width).toBe('1px');
      expect(style.height).toBe('1px');
      expect(style.overflow).toBe('hidden');
      expect(style.clipPath).toBe('inset(50%)');
      expect(computedStyleFor('wf-map-counts-second', ['wf-map-tab']).display).toBe('none');
    } finally {
      cleanup();
    }
  });

  it('the second line stays shown without the `.wf-map-tab` ancestor', () => {
    const slice = extractRulesIncludingMedia('.wf-map-counts-second');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('wf-map-counts-second').display).not.toBe('none');
    } finally {
      cleanup();
    }
  });

  it('Leaflet\'s native zoom control is hidden under `.wf-map-tab` — pinch takes over', () => {
    const slice = extractRulesIncludingMedia('.leaflet-control-zoom');
    expect(slice).toContain('.wf-map-tab .leaflet-control-zoom');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('leaflet-control-zoom', ['wf-map-tab']).display).toBe('none');
    } finally {
      cleanup();
    }
  });

  it('⚠️ stays visible without `.wf-map-tab` — the Plan-tab overlay\'s own zoom control must survive this rule', () => {
    const slice = extractRulesIncludingMedia('.leaflet-control-zoom');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('leaflet-control-zoom').display).not.toBe('none');
    } finally {
      cleanup();
    }
  });

  it('the Heat/Pins cluster stays a CENTRED COLUMN on the phone, not a row (review finding)', () => {
    // An earlier cut switched this to `flex-direction: row`, which meant fitting the segmented
    // toggle AND the ramp key side by side in one ~125px bar column instead of stacking them —
    // the opposite of what a cramped column needs. The fix keeps the desktop's column direction
    // (no override) and only re-centres the cross-axis alignment.
    const slice = extractRulesIncludingMedia('.wf-map-toolbar-cluster');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-map-toolbar-cluster', ['wf-map-tab']);
      expect(style.flexDirection).not.toBe('row');
      expect(style.alignItems).toBe('center');
      expect(style.justifyContent).toBe('center');
    } finally {
      cleanup();
    }
  });

  it('⚠️ the ramp key STAYS on the phone — hiding it here AND the Legend below left no colour key at all', () => {
    const slice = extractRulesIncludingMedia('.wf-map-key');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-map-key', ['wf-map-tab', 'wf-map-toolbar-cluster']);
      expect(style.display).not.toBe('none');
      // Shrunk to fit its ~125px column (one narrow mono line), not hidden.
      expect(style.fontSize).toBe('10px');
      expect(computedStyleFor('wf-map-key-ramp', ['wf-map-tab', 'wf-map-toolbar-cluster']).width).toBe('26px');
    } finally {
      cleanup();
    }
  });

  it('stays at its full desktop size without the `.wf-map-tab` ancestor', () => {
    const slice = extractRulesIncludingMedia('.wf-map-key');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('wf-map-key').fontSize).toBe('10px');
    } finally {
      cleanup();
    }
  });

  it('⚠️ BLOCKING (adversarial review): `.map-home-control` (⌂) is hidden alongside the zoom control — it was invisible AND untappable under the new bar', () => {
    const slice = extractRulesIncludingMedia('.map-home-control');
    expect(slice).toContain('.wf-map-tab .map-home-control');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('map-home-control', ['wf-map-tab']).display).toBe('none');
    } finally {
      cleanup();
    }
  });

  it('⌂ stays visible without `.wf-map-tab` — desktop/tablet and the overlay must keep it', () => {
    const slice = extractRulesIncludingMedia('.map-home-control');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('map-home-control').display).not.toBe('none');
    } finally {
      cleanup();
    }
  });

  it.each(RESTING_HEIGHTS)('⚠️ M2: the bottom-left chrome (LITE upsell) clears the SHEET and the ATTRIBUTION row, never a bar that no longer renders on this viewport — the sheet at rest at %ipx', (psh) => {
    // `.wf-map-chrome-tr` is not rendered on the phone at all (task 1, §1 #1) — the bar this test
    // used to clear is gone, and the floor this chip must clear now is the peek sheet's own
    // collapsed height PLUS attribution's real row, which sits directly above it (see index.css's
    // own comment on `.wf-map-chrome-bl`, above, for why attribution — full-width by measurement —
    // still cannot be shared with).
    const slice = extractRulesIncludingMedia(['.wf-map-chrome-bl', '.leaflet-bottom.leaflet-right']);
    const cleanup = inject(atPsh(slice, psh));
    try {
      const attributionBottom = parseFloat(
        computedStyleFor('leaflet-bottom leaflet-right', ['wf-map-tab']).paddingBottom,
      );
      const blBottom = parseFloat(computedStyleFor('wf-map-chrome-bl', ['wf-map-tab']).bottom);
      const MEASURED_ATTRIBUTION_HEIGHT = 14; // C2's one line: 8.5px text on a 14px line, documented in index.css
      const CLEARANCE_GAP = 8;
      expect(attributionBottom).toBe(psh);
      expect(blBottom).toBeGreaterThanOrEqual(attributionBottom + MEASURED_ATTRIBUTION_HEIGHT + CLEARANCE_GAP);
    } finally {
      cleanup();
    }
  });

  it('the bottom-left chrome sits at its desktop offset (8px) without `.wf-map-tab` — the overlay is untouched', () => {
    const slice = extractRulesIncludingMedia('.wf-map-chrome-bl');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('wf-map-chrome-bl').bottom).toBe('8px');
    } finally {
      cleanup();
    }
  });

  it('⚠️ the window dropdown\'s full-width fix needs `max-width: none` too — `width: auto` alone left the base rule\'s cap standing', () => {
    const slice = extractRulesIncludingMedia('.wf-win-menu');
    expect(slice).toContain('max-width: none');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('wf-win-menu').maxWidth).toBe('none');
    } finally {
      cleanup();
    }
  });

  it('⚠️ M1 (map-mobile-sheet-plan.md §3 M1 task 2): the scored-locations toast leaves the bottom lifted stack for a fixed, centred top position', () => {
    // PR #741 lifted this chip clear of the bar at `bottom: 152px`; M1 moves it out of the bottom
    // stack entirely rather than re-tuning that offset — the design's Frame section fixes it at
    // `top: 62px`, centred, independent of the bar/strip/footer arithmetic this file otherwise
    // tracks (THE SWEEP, below, no longer carries it as a candidate).
    const slice = extractRulesIncludingMedia('.wf-map-scored-legend');
    expect(slice).toContain('.wf-map-tab .wf-map-scored-legend');
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-map-scored-legend', ['wf-map-tab']);
      // 62px when `--wf-chrome-tl-h` is unset (40px control + 22); jsdom 31 resolves the `calc(var())`.
      // Two figures, so a plain `top: 62px` rule that ignored the variable would fail the second: with
      // the control at 50px the toast sits at 72px, and no bottom-stack offset (152px) matches either.
      expect(style.top).toBe('62px');
      const tab = document.createElement('div');
      tab.className = 'wf-map-tab';
      tab.style.setProperty('--wf-chrome-tl-h', '50px');
      const toast = document.createElement('div');
      toast.className = 'wf-map-scored-legend';
      tab.appendChild(toast);
      document.body.appendChild(tab);
      try {
        expect(getComputedStyle(toast).top).toBe('72px');
      } finally {
        tab.remove();
      }
      expect(style.left).toBe('50%');
      expect(style.bottom).toBe('auto');
      expect(style.right).toBe('auto');
      expect(style.transform).toBe('translateX(-50%)');
      // One line, as the design's toast rule says — centred at 390px it wrapped to three otherwise.
      expect(style.whiteSpace).toBe('nowrap');
    } finally {
      cleanup();
    }
    // ⚠️ `transition` is asserted on the RAW rule text, not a computed style: this file's own
    // extractor strips every `@media` wrapper it slices through, including the UNRELATED
    // `prefers-reduced-motion` block a few lines below that shares this exact selector — injecting
    // both rules unconditionally would let the reduced-motion arm's `transition: none` win the
    // cascade by source order, regardless of which media condition a real browser would apply. The
    // raw-text check pins the base rule's own declaration without dragging that second rule in.
    const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.wf-map-tab \.wf-map-scored-legend\s*\{[^}]*transition:\s*opacity/);
  });

  it('drops the fade transition under `prefers-reduced-motion: reduce` — the state change stays, the animation does not', () => {
    // A standalone top-level block (this file's own convention, `index.css` ~1694/~2889/~9624) —
    // pinned by raw text for the same reason as the test above: injecting it through this file's
    // media-stripping extractor would make it indistinguishable from an unconditional override.
    const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.wf-map-tab \.wf-map-scored-legend\s*\{\s*transition:\s*none;?\s*\}/,
    );
  });

  it('the `wf-map-scored-legend-gone` class (added 3,000 ms after the toast\'s key last changes, `MapView.jsx`) fades it out and drops it from the hit-test', () => {
    const slice = extractRulesIncludingMedia('.wf-map-scored-legend');
    const cleanup = inject(slice);
    try {
      const el = document.createElement('div');
      el.className = 'wf-map-scored-legend wf-map-scored-legend-gone';
      const ancestor = document.createElement('div');
      ancestor.className = 'wf-map-tab';
      ancestor.appendChild(el);
      document.body.appendChild(ancestor);
      cleanupFns.push(() => ancestor.remove());
      const style = getComputedStyle(el);
      expect(style.opacity).toBe('0');
      expect(style.pointerEvents).toBe('none');
    } finally {
      cleanup();
    }
  });

  it('the tide-strip-on override for the scored-legend chip is GONE (M1 retired it — the toast no longer rides the strip-displaced bottom stack)', () => {
    // Left standing, this rule's higher specificity (three classes vs the base rule's two) would
    // still win the cascade for `bottom`, re-introducing a `bottom` value alongside the base rule's
    // `top: 62px` and over-constraining the box (`height: auto` with both set stretches it to fill
    // the gap rather than sizing to content) — see index.css's own note at this rule's old site.
    const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/\.wf-map-tab\.wf-tide-strip-on\s+\.wf-map-scored-legend/);
  });

  it('touches nothing without `.wf-map-tab` — the desktop offset is Tailwind\'s own `bottom-2` utility, not an index.css rule', () => {
    // Unlike `.wf-map-chrome-bl`/`.leaflet-control-zoom` above, this element has NO base rule in
    // `index.css` at all — `wf-map-scored-legend` exists purely as this phone media query's own
    // hook; its desktop position is entirely Tailwind's compiled `bottom-2` class (invisible to
    // this slicer, and to `vite.config.js`'s `css: false` test environment generally — a browser
    // claim). So the honest claim here is narrower: without the ancestor, this slice touches
    // `bottom` not at all, leaving Tailwind's own utility in sole, uncontested control.
    const slice = extractRulesIncludingMedia('.wf-map-scored-legend');
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('wf-map-scored-legend').bottom).toBe('auto');
    } finally {
      cleanup();
    }
  });

  it.each(RESTING_HEIGHTS)('⚠️ M2: Leaflet\'s attribution control lifts clear of the PEEK SHEET (not the retired bar) via its corner container\'s padding — the sheet\'s resting height, %ipx', (psh) => {
    // `--psh`, exactly the sheet's own RESTING height (§3 M2 task 8; state-driven since Ask, F4) — no
    // extra clearance gap is needed the way the row ABOVE attribution takes one: the sheet's own
    // border/shadow already reads as a hard edge, and the corner container's padding moves the whole
    // control up by exactly this figure.
    const slice = extractRulesIncludingMedia('.leaflet-bottom.leaflet-right');
    expect(slice).toContain('.wf-map-tab .leaflet-bottom.leaflet-right');
    // …and it is the property, with no literal of its own to drift from it.
    expect(slice).toContain('padding-bottom: var(--psh, 74px)');
    const cleanup = inject(atPsh(slice, psh));
    try {
      const corner = computedStyleFor('leaflet-bottom leaflet-right', ['wf-map-tab']);
      expect(parseFloat(corner.paddingBottom)).toBe(psh);
    } finally {
      cleanup();
    }
  });

  it('the P3 quieting styles on `.leaflet-control-attribution` itself are untouched by the corner\'s padding fix', () => {
    // A DIFFERENT selector (the control, not its corner container) — this pins that the two
    // remain independent, so a legibility regression could never hide behind this file's own
    // green geometry assertions above.
    const slice = extractRulesIncludingMedia('.leaflet-control-attribution');
    // jsdom resolves neither `var()` nor `color-mix()`: the one token read is written out as the colour it is.
    expect(slice).toContain('color: color-mix(in srgb, var(--color-ink) 30%, transparent)');
    const cleanup = inject(slice.replace('color-mix(in srgb, var(--color-ink) 30%, transparent)', 'rgba(237, 242, 247, 0.3)'));
    try {
      const style = computedStyleFor('leaflet-control-attribution');
      expect(style.fontSize).toBe('9px');
      expect(style.color).toBe('rgba(237, 242, 247, 0.3)');
    } finally {
      cleanup();
    }
  });

  it('the attribution corner keeps its desktop padding (none) without `.wf-map-tab` — the overlay is untouched', () => {
    // `.leaflet-bottom.leaflet-right`'s OWN base geometry (`position: absolute; bottom: 0;`) lives
    // in the vendored `leaflet/dist/leaflet.css`, never injected here — this slice, drawn only
    // from `index.css`, touches `padding-bottom` not at all without the ancestor, so jsdom's
    // initial value stands. `parseFloat`, not a literal string match: jsdom represents "nothing
    // set" as the bare `'0'` rather than a real browser's normalised `'0px'`.
    const slice = extractRulesIncludingMedia('.leaflet-bottom.leaflet-right');
    const cleanup = inject(slice);
    try {
      expect(parseFloat(computedStyleFor('leaflet-bottom leaflet-right').paddingBottom)).toBe(0);
    } finally {
      cleanup();
    }
  });

  /**
   * THE SWEEP (PR #741 review, extended by a live-measurement review): "enumerate everything
   * absolutely positioned within the map frame that can occupy the bottom ~90px at ≤639px" —
   * recorded here so a third Codex round (or a fourth review) has to find something genuinely NEW
   * rather than rediscover this inventory.
   *
   * ⚠️ Each-vs-BAR is not enough. The PR #741 round proved every lifted element clears the bar,
   * and shipped exactly that check — but a live 390×780 pass then measured the scored-locations
   * chip (rect x:125–336, y:678–704) and Leaflet's attribution control (rect x:0–390, y:677–704)
   * sharing the identical `bottom: 76px` row and overlapping EACH OTHER: the credits were obscured
   * again, by a neighbour instead of the bar. The fix (`index.css`'s own stack comment above
   * `.wf-map-counts-footer`) staggers every lifted element into its own row rather than trying to
   * prove any two share a row safely by width — the attribution's measured rect spans the FULL
   * frame width, so anything sharing its row collides with it regardless of the other element's
   * own width, and the viewline-upsell chip's text is long enough to make the same true of ANY
   * row it joins. This describe block is the PAIRWISE matrix that fix demands: every one of the 6
   * pairs among {bar, attribution, counts footer, chrome-bl/upsell}, not merely each vs the bar.
   *
   * Considered and a CANDIDATE (all pairwise-checked below, "everything active" — a scored solar
   * window, a LITE reader mid aurora alert, and an active filter, simultaneously):
   *   - `.wf-map-peek` COLLAPSED (the peek sheet, map-mobile-sheet-plan.md §3 M2) — the new BASE
   *     of the stack, replacing the bar this sweep used to clear.
   *   - `.wf-map-chrome-bl` (LITE viewline-upsell chip) — lifted, PR #741 review round 1.
   *   - `.leaflet-bottom.leaflet-right` (Leaflet's attribution corner) — lifted, PR #741; still the
   *     LOWEST lifted row above the sheet, since it is full-width and cannot share one with
   *     anything.
   *
   * ⚠️ **`.wf-map-scored-legend` LEFT this sweep at M1**, and **`.wf-map-chrome-tr`
   * (the old bar) and `.wf-map-counts-footer` both LEFT it at M2** (§3 M2 task 8, §4 #10): the bar
   * is not rendered on the phone at all any more (its children moved into the peek sheet's Layers
   * section), and the counts footer has no phone home and is unconditionally `sr-only`-clipped —
   * neither occupies a real position in this stack any more, so testing either as a bottom-anchored
   * rect would be testing a claim the CSS no longer makes.
   *
   * Considered and RULED OUT (not a candidate, with the reason, so the next reviewer does not
   * have to re-derive it):
   *   - `.leaflet-control-zoom` / `.map-home-control` — HIDDEN outright on the phone, not merely
   *     repositioned; nothing to be disjoint FROM.
   *   - `.wf-legend-chip` / `.wf-legend-panel` — `MapView.jsx` does not mount `MapLegendPanel` at
   *     all under `isMobile`; there is no element to collide.
   *   - `.wf-maplab-tip` (the desktop hover tooltip) — mouse-only by construction
   *     (`onMouseEnter`/`onMouseMove`), which a touch tap never fires; it cannot appear on a phone.
   *   - `.wf-selmk` / `.wf-callout` (the selection ring/card) — not a static `bottom:` rule at all;
   *     `MapCallout`'s own phone band reads the sheet's fixed `--psh` obstacle directly rather than
   *     measuring a DOM rect (map-mobile-sheet-plan.md §5 D-7) — a browser claim, not this file's.
   *   - `WindowControl`'s dropdown — never opens on the phone at all (the pill body opens the peek
   *     sheet's Windows section instead, §3 M2 task 4).
   *   - `FiltersPopover`/`RegionsJump`'s phone panels — `BottomSheet`s that cover the whole frame
   *     while open (their own backdrop), not passive residents of a fixed bottom band; opening
   *     either collapses the peek sheet by exclusivity (the swap-not-stack rule the phone already
   *     had), so the two are also mutually exclusive with the sheet being open.
   *
   * The check itself is ARITHMETIC, not real layout (jsdom computes none): each candidate's own
   * declared `bottom`/`padding-bottom`/`height` (real, extracted from `index.css` where it is a
   * literal) plus a documented assumed or measured height is converted into a `{top, bottom}` rect
   * against a fixed frame height (780px — the live-measured no-scroll figure), then every PAIR of
   * rects is checked for vertical disjointness. Vertical alone is deliberate and sufficient here —
   * the fix stacks every element into its own row precisely so no pair's horizontal footprint
   * (unmeasured for two of these three, and provably close to the full frame width for the
   * remaining one) ever needs estimating at all. Re-tuning any offset only has to keep every
   * pairwise inequality true, not hit these exact numbers.
   */
  describe('THE SWEEP — full pairwise disjointness across the whole lifted stack, everything active at once', () => {
    const FRAME_HEIGHT = 780;
    const ASSUMED_CHIP_HEIGHT = 28; // a single-line pill/text chip — chrome-bl
    const MEASURED_ATTRIBUTION_HEIGHT = 14; // C2's one line (was 27 wrapped): 14px line-height, nowrap

    /** `{top, bottom}` of an element anchored `bottomPx` from the frame's own bottom edge,
     * `heightPx` tall — both measured downward from the frame's TOP, matching
     * `getBoundingClientRect`'s own axis. */
    function rectFromBottom(bottomPx, heightPx) {
      return { top: FRAME_HEIGHT - bottomPx - heightPx, bottom: FRAME_HEIGHT - bottomPx };
    }

    /** Two rects share no pixel row — the ONLY claim this file can make without real layout
     * (see the class doc: horizontal footprints are not all measured, so the fix avoids needing
     * them at all by keeping every row exclusive). */
    function verticallyDisjoint(a, b) {
      return a.bottom <= b.top || b.bottom <= a.top;
    }

    it.each(RESTING_HEIGHTS)('every one of the 3 pairs among {peek sheet, attribution, chrome-bl} is vertically disjoint — the sheet at rest at %ipx', (psh) => {
      const slice = extractRulesIncludingMedia([
        '.wf-map-chrome-bl', '.leaflet-bottom.leaflet-right',
      ]);
      const cleanup = inject(atPsh(slice, psh));
      try {
        const attributionBottom = parseFloat(
          computedStyleFor('leaflet-bottom leaflet-right', ['wf-map-tab']).paddingBottom,
        );

        const rects = {
          peek_sheet: rectFromBottom(0, psh),
          attribution: rectFromBottom(attributionBottom, MEASURED_ATTRIBUTION_HEIGHT),
          chrome_bl: rectFromBottom(
            parseFloat(computedStyleFor('wf-map-chrome-bl', ['wf-map-tab']).bottom),
            ASSUMED_CHIP_HEIGHT,
          ),
        };

        // The geometry itself must fit the frame — a passing pairwise matrix built from rects
        // that overflow the top of the frame would prove nothing real.
        for (const [name, rect] of Object.entries(rects)) {
          expect(rect.top, `${name}'s rect overflows the frame`).toBeGreaterThanOrEqual(0);
        }

        const names = Object.keys(rects);
        const collisions = [];
        for (let i = 0; i < names.length; i += 1) {
          for (let j = i + 1; j < names.length; j += 1) {
            if (!verticallyDisjoint(rects[names[i]], rects[names[j]])) {
              collisions.push(`${names[i]} vs ${names[j]}`);
            }
          }
        }
        // A named list on failure, not a bare boolean — exactly the shape that would have named
        // "scored_legend vs attribution" directly instead of needing a live pass to find it.
        expect(collisions, `overlapping pairs: ${collisions.join(', ')}`).toEqual([]);
      } finally {
        cleanup();
      }
    });
  });
});

/**
 * ⚠️ M3 (map-mobile-sheet-plan.md §3 M3 task 5): the phone tide strip and its `--tsh`-driven
 * `.wf-map-chrome-bl` override are RETIRED, not merely re-tuned — the peek sheet's Tide section
 * (`MapPeekTideSection`) replaces the strip's phone content, and every phone obstacle reads the
 * sheet's own fixed `--psh` instead of a live-measured strip height (§5 D-7). This describe block
 * used to assert the strip's own phone geometry (T7); it now asserts that geometry is GONE and that
 * `.wf-map-chrome-bl`'s phone `bottom` no longer branches on `--tsh`/`.wf-tide-strip-on` at all —
 * the M2 formula (`calc(var(--psh, 74px) + 27px + 8px)`) is the only value left, on the phone, in EITHER state.
 */
describe('the phone tide strip is retired (map-mobile-sheet-plan.md §3 M3)', () => {
  it('`.wf-map-tide-strip` carries no phone-media override any more — only the desktop/tablet rule survives', () => {
    const slice = extractRulesIncludingMedia('.wf-map-tide-strip');
    // The retired phone literals (`bottom: 112px`, `left: 8px`) must not appear in whatever this
    // needle now extracts, media-scoped or not.
    expect(slice).not.toContain('112px');
    expect(slice).not.toMatch(/left:\s*8px/);
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('wf-map-tide-strip', ['wf-map-tab']);
      // No phone override left to win the cascade — the `.wf-map-tab` ancestor makes no
      // difference now, which is exactly the point.
      expect(style.position).toBe('relative');
      expect(style.width).toBe('474px');
    } finally {
      cleanup();
    }
  });

  it('`.wf-map-tab.wf-tide-strip-on .wf-map-chrome-bl` no longer exists — the phone chain never branches on `--tsh`', () => {
    const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/\.wf-map-tab\.wf-tide-strip-on\s+\.wf-map-chrome-bl/);
  });

  it.each([[74, '96px']])('the phone `.wf-map-chrome-bl` bottom is the sheet\'s resting height plus the one-line attribution plus the clearance, unaffected by `.wf-tide-strip-on` — %ipx → %s', (psh, bottom) => {
    const slice = extractRulesIncludingMedia('.wf-map-chrome-bl');
    // calc(var(--psh, 74px) + 14px + 8px) — the sheet's own RESTING height, plus attribution's ONE line
    // (C2 S9: 14px, was a wrapped 27px), plus this stack's standing clearance.
    expect(slice).toContain('calc(var(--psh, 74px) + 14px + 8px)');
    const cleanup = inject(atPsh(slice, psh));
    try {
      for (const ancestors of [['wf-map-tab'], ['wf-map-tab wf-tide-strip-on']]) {
        expect(computedStyleFor('wf-map-chrome-bl', ancestors).bottom).toBe(bottom);
      }
    } finally {
      cleanup();
    }
  });

  it('the counts footer stays `sr-only`-clipped on the phone, unconditionally — unaffected by the strip\'s removal (§4 #10, unconditional since M2)', () => {
    const slice = extractRulesIncludingMedia('.wf-map-counts-footer');
    const cleanup = inject(slice);
    try {
      for (const ancestors of [['wf-map-tab'], ['wf-map-tab wf-tide-strip-on']]) {
        const style = computedStyleFor('wf-map-counts-footer', ancestors);
        expect(style.display).not.toBe('none');
        expect(style.position).toBe('absolute');
        expect(style.width).toBe('1px');
        expect(style.height).toBe('1px');
        expect(style.overflow).toBe('hidden');
        expect(style.clipPath).toBe('inset(50%)');
      }
    } finally {
      cleanup();
    }
  });
});

// map-mobile-compact-plan.md C2 step 5 / S9; docs/design/map-mobile-compact/README.md §5.
describe('the phone attribution is ONE tappable line, below the sheet (C2)', () => {
  const ATTRIBUTION = ['.leaflet-control-attribution', '.leaflet-bottom.leaflet-right'];

  it('is one line on the phone: 10px / 14px, nowrap, ellipsis, clipped, max 240px, a pointer', () => {
    const slice = extractRulesIncludingMedia(ATTRIBUTION);
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('leaflet-control-attribution', ['wf-map-tab']);
      expect(style.fontSize).toBe('10px');
      expect(style.lineHeight).toBe('14px');
      expect(style.whiteSpace).toBe('nowrap');
      expect(style.overflow).toBe('hidden');
      expect(style.textOverflow).toBe('ellipsis');
      expect(style.maxWidth).toBe('240px');
      expect(style.cursor).toBe('pointer');
      expect(style.padding).toBe('0px 6px');
    } finally {
      cleanup();
    }
  });

  it('is untouched off the phone / outside `.wf-map-tab`: the P3 9px, with no nowrap, clip or cap', () => {
    const slice = extractRulesIncludingMedia(ATTRIBUTION);
    const cleanup = inject(slice);
    try {
      const style = computedStyleFor('leaflet-control-attribution');
      expect(style.fontSize).toBe('9px');
      expect(style.whiteSpace).not.toBe('nowrap');
      expect(style.maxWidth).not.toBe('240px');
      expect(style.cursor).not.toBe('pointer');
    } finally {
      cleanup();
    }
  });

  it('every phone attribution rule sits inside the (max-width: 639px) query — desktop and tablet are provably unchanged', () => {
    const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const phone = sliceTopLevelBlocks(css).filter((b) => b.selector.startsWith('@media') && b.selector.includes('max-width: 639px'));
    const inPhone = phone.map((b) => b.bodyInner).join('\n');
    expect(inPhone).toContain('.wf-map-tab .leaflet-control-attribution {');
    expect(inPhone).toContain('.wf-attr-full');
    expect(inPhone).toContain('.wf-attr-open');
    // …and nothing outside a media block mentions the toggle classes.
    const outside = sliceTopLevelBlocks(css).filter((b) => !b.selector.startsWith('@media')).map((b) => b.selector).join('\n');
    expect(outside).not.toMatch(/wf-attr-(full|open)/);
  });

  it('expanded (`wf-attr-full`): wraps, grows to 370px, and is OPAQUE', () => {
    const slice = extractRulesIncludingMedia(ATTRIBUTION);
    // jsdom does not resolve `var()`: the opaque fill is the `bg` token, written out as the colour it is.
    expect(slice).toContain('var(--color-bg)');
    const cleanup = inject(slice.replaceAll('var(--color-bg)', '#0E141B'));
    try {
      const style = computedStyleFor('leaflet-control-attribution wf-attr-full', ['wf-map-tab']);
      expect(style.whiteSpace).toBe('normal');
      expect(style.maxWidth).toBe('370px');
      expect(style.backgroundColor).toBe('rgb(14, 20, 27)');
    } finally {
      cleanup();
    }
  });

  it('expanded: z-index sits ABOVE `.wf-map-chrome-bl` (1100) and BELOW the sheet (1120), on the control and on its corner', () => {
    const slice = extractRulesIncludingMedia([...ATTRIBUTION, '.wf-map-chrome-bl', '.wf-map-peek']);
    const cleanup = inject(slice);
    try {
      const control = Number(computedStyleFor('leaflet-control-attribution wf-attr-full', ['wf-map-tab']).zIndex);
      const corner = Number(computedStyleFor('leaflet-bottom leaflet-right wf-attr-open', ['wf-map-tab']).zIndex);
      const chromeBl = Number(computedStyleFor('wf-map-chrome-bl', ['wf-map-tab']).zIndex);
      const sheet = Number(computedStyleFor('wf-map-peek').zIndex);
      expect(chromeBl).toBe(1100);
      expect(sheet).toBe(1120);
      for (const z of [control, corner]) {
        expect(z).toBeGreaterThan(chromeBl);
        expect(z).toBeLessThan(sheet);
      }
    } finally {
      cleanup();
    }
  });

  it('collapsed, the corner takes no z-index of its own (only the expanded one is raised)', () => {
    const slice = extractRulesIncludingMedia(ATTRIBUTION);
    const cleanup = inject(slice);
    try {
      expect(computedStyleFor('leaflet-bottom leaflet-right', ['wf-map-tab']).zIndex).toBe('auto');
    } finally {
      cleanup();
    }
  });
});
