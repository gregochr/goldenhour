import {
  describe, it, expect, afterEach,
} from 'vitest';
import { blocksText, flattenRules, readCssNoComments } from './cssTestKit.js';
import { readAppCss } from './appCss.js';
import { PHONE_QUERY } from '../utils/phoneLayout.js';

/**
 * The phone masthead chrome (map-mobile-compact-plan.md C1, README §1–§3 and §6), asserted against the
 * REAL `index.css` with the slicer `mapPhoneChromeCascade.test.jsx` documents — a rule inside
 * `@media (max-width: 639px), (orientation: portrait) and (max-width: 759px)` is lifted out with its wrapper stripped, which is "what wins once the
 * query matches". jsdom evaluates no media query, so the PHONE slice and the BASE slice (top-level
 * rules only) are injected separately: what the phone changes is the difference, and what desktop
 * keeps is the base alone.
 *
 * <p>(The phone tab bar's hit-area tests lived here until the tabs went, one-screen-plan.md O3.)
 */


/**
 * Rules whose selector contains any needle, in source order.
 *
 * @param {string[]} needles substrings, any one of which selects a rule
 * @param {'phone'|'base'} arm `base` keeps top-level rules only; `phone` adds the rules of every
 *        `@media (max-width: 639px), (orientation: portrait) and (max-width: 759px)` block (wrapper stripped), at their source position
 */
function rules(needles, arm) {
  const phone = (header) => arm === 'phone' && header === `@media ${PHONE_QUERY}`;
  return blocksText(flattenRules(readCssNoComments(), phone)
    .filter((b) => needles.some((n) => b.selector.includes(n))));
}

const cleanups = [];
function inject(slice) {
  const el = document.createElement('style');
  el.textContent = slice;
  document.head.appendChild(el);
  cleanups.push(() => el.remove());
}
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
  document.body.innerHTML = '';
});

describe('the masthead line (README §1)', () => {
  it('is one 51px row (52px with the band\'s 1px border) and no vertical inset, on the phone only', () => {
    inject(rules(['.wf-mast'], 'phone'));
    document.body.innerHTML = '<div class="wf-mast-row" id="r"></div>';
    expect(getComputedStyle(document.getElementById('r')).height).toBe('51px');
    // `padding: 0 var(--wf-gutter)`, read as text for the same reason as the tab bar's.
    expect(rules(['.wf-mast'], 'phone')).toMatch(/\.wf-mast \{ padding: 0 var\(--wf-gutter\); \}/);
  });

  it('draws the ⋯ box at 30px with a 40px hit area, rows at 44px, a 210px popover', () => {
    const css = rules(['.wf-mast-menu'], 'phone');
    expect(css).toMatch(/\.wf-mast-menu-btn \{[^}]*width: 30px;[^}]*height: 30px;[^}]*border: 1px solid var\(--color-edge\);[^}]*border-radius: var\(--r-ctl\)/);
    // 30 + 5 on each side = 40.
    expect(css).toMatch(/\.wf-mast-menu-btn::before \{[^}]*inset: -5px/);
    expect(css).toMatch(/\.wf-mast-menu-row,\s*\.wf-mast-menu-status \{[^}]*min-height: 44px/);
    expect(css).toMatch(/\.wf-mast-menu-pop \{[^}]*width: 210px[^}]*background: var\(--color-surface\)/);
  });

  it('hides the menu\'s status strip when the app\'s node renders nothing, and tones by data-status', () => {
    const css = rules(['.wf-mast-menu-status-wrap', '.wf-mast-dot-disc', '.wf-mast-status-word'], 'phone');
    expect(css).toMatch(/\.wf-mast-menu-status-wrap:empty \{ display: none; \}/);
    for (const s of ['UP', 'DEGRADED', 'DOWN']) {
      expect(css).toContain(`.wf-mast-dot-disc[data-status='${s}']`);
      expect(css).toContain(`.wf-mast-status-word[data-status='${s}']`);
    }
  });

  it('has no light-time rules at all: the phone masthead draws no times (screen-spec.md P4)', () => {
    const css = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toContain('.wf-mast-times');
    expect(css).not.toContain('.wf-mast-time ');
    expect(css).not.toContain('.wf-mast-arrow');
  });

  it('does not draw the empty banner block above the masthead on a phone, and leaves it alone elsewhere', () => {
    expect(rules(['.wf-banners'], 'phone')).toMatch(/\.wf-banners:not\(:has\(:not\(:empty\)\)\) \{ display: none; \}/);
    expect(rules(['.wf-banners'], 'base')).toBe('');
  });

  it('draws ⌕ Find as a 30px box in the brand row, and the light as a 44px stacked 13px 700 button', () => {
    const css = rules(['.wf-mast-find', '.wf-today-btn'], 'phone');
    expect(css).toMatch(/\.wf-mast-find \{[^}]*height: 30px[^}]*border: 1px solid var\(--color-edge\)/);
    expect(css).toMatch(/\.wf-mast-find:focus-visible \{[^}]*box-shadow: inset/);
    expect(css).toMatch(/\.wf-today-btn \{[^}]*flex-direction: column[^}]*min-height: 44px[^}]*font-size: 13px[^}]*font-weight: 700/);
  });

  it('draws the light popover under the row, non-modal, above a transparent catcher', () => {
    const css = rules(['.wf-today-pop', '.wf-today-catcher', '.wf-today-wrap'], 'phone');
    expect(css).toMatch(/\.wf-today-catcher \{[^}]*position: fixed[^}]*inset: 0/);
    // Bleeds above and below the screen, for a browser that confines a fixed box to the size container around it.
    expect(css).toMatch(/\.wf-today-catcher::before \{[^}]*position: absolute; inset: -100vh 0/);
    // Placed against the row (the wrap is not positioned): 2.5px under the 51px row, and never past the screen's edge.
    expect(css).toMatch(/\.wf-today-wrap \{[^}]*position: static/);
    expect(css).toMatch(/\.wf-today-pop \{[^}]*position: absolute[^}]*top: calc\(100% \+ 2\.5px\)[^}]*width: 250px/);
    expect(css).toMatch(/\.wf-today-pop \{[^}]*left: min\(95\.6px, calc\(100% \+ 16px - 250px\)\);[^}]*max-width: 100%/);
  });

  it('hides the lens past This week with visibility, at EVERY width, keeping its sticky slot (no display, no spacer)', () => {
    const base = rules(['.wf-lens-away'], 'base');
    expect(base).toMatch(/\.wf-lens-away \{\s*visibility: hidden;\s*\}/);
    expect(base).not.toMatch(/display/);
    // The one-line state is gone entirely: no summary, no collapsed lens, no spacer, no body wrapper, in any arm.
    expect(rules(['.wf-lens-summary', '.wf-lens-spacer', '.wf-lens-collapsed', '.wf-lens-body'], 'phone')).toBe('');
  });

  it('gives Further ahead its own top and reserve, and leaves This week on the shared full-lens variables', () => {
    const css = rules(['.wf-further-ahead', '.wf-sec-bar-ahead', '.wf-sec', '.wf-yp :is'], 'base');
    expect(css).toMatch(/\.wf-sec-bar-ahead \{[^}]*top: calc\(var\(--safe-t\) \+ max\(0px, var\(--wf-ahead-top, 0px\) - 1px\)\)/);
    expect(css).toMatch(/\.wf-sec\.wf-further-ahead \{[^}]*scroll-margin-top: calc\(var\(--safe-t\) \+ var\(--wf-ahead-top, 0px\)\)/);
    expect(css).toMatch(/\.wf-sec-bar-ahead > \.wf-sec-h \{[^}]*scroll-margin-top: calc\(var\(--safe-t\) \+ var\(--wf-ahead-top, 0px\) \+ 2px\)/);
    expect(css).toMatch(/\.wf-further-ahead :is\(button, a, \[tabindex\]\):not\(\.wf-sec-h\) \{[^}]*var\(--wf-ahead-reserve, 44px\)/);
    // This week's targets keep reading the full lens: zeroing these would scroll a This week target under a lens that returns.
    expect(css).toMatch(/\.wf-sec \{[^}]*scroll-margin-top: calc\(var\(--safe-t\) \+ var\(--wf-bar-h, 54px\)\)/);
    expect(css).toMatch(/\.wf-sec-h \{[^}]*scroll-margin-top: calc\(var\(--safe-t\) \+ var\(--wf-bar-h, 54px\) \+ 2px\)/);
    // Your places sits above This week's section: only the lens bar is stuck over it, so it reserves against that alone.
    expect(css).toMatch(/\.wf-yp :is\(button, a, \[tabindex\]\) \{[^}]*var\(--wf-bar-h, 54px\) \+ 2px/);
  });

  it('⚠️ keeps every phone-only rule out of the base stylesheet, so desktop and tablet cannot see it', () => {
    const base = rules(['.wf-mast-row', '.wf-mast-find', '.wf-today-btn', '.wf-today-pop', '.wf-today-catcher', '.wf-mast-dot'], 'base');
    expect(base).toBe('');
    // …and the desktop masthead padding is still the base 14px.
    expect(rules(['.wf-mast'], 'base')).toMatch(/\.wf-mast \{[^}]*padding: 14px var\(--wf-gutter\);/);
  });
});

describe('the ☰ menu is drawn at EVERY width (one-screen-plan.md D14)', () => {
  it('lives in the base stylesheet, not the phone media block: the button, the popover, the catcher and the rows', () => {
    const base = rules(['.wf-mast-menu'], 'base');
    ['.wf-mast-menu {', '.wf-mast-menu-btn {', '.wf-mast-menu-pop {', '.wf-mast-menu-catcher {', '.wf-mast-menu-row'].forEach((needle) => {
      expect(base).toContain(needle);
    });
  });
});

describe('the unset nudge is calm slate on EVERY width (README §6)', () => {
  const NEEDLES = ['.wf-today-nudge'];

  it('lives in the base stylesheet, not a media block, so it applies at every width', () => {
    const base = rules(NEEDLES, 'base');
    expect(base).toMatch(/\.wf-today-nudge \{[^}]*color: var\(--color-nudge\)/);
  });

  // jsdom resolves neither `var()` nor `color-mix()`, so the colours are read as the declarations the rules carry.
  it.each(['base', 'phone'])('paints the border and fill, and the label and pin ink (%s)', (arm) => {
    const css = rules(NEEDLES, arm);
    expect(css).toMatch(/\.wf-today-nudge \{[^}]*border: 1px solid color-mix\(in srgb, var\(--color-nudge\) 75%, transparent\)/);
    expect(css).toMatch(/\.wf-today-nudge \{[^}]*background: color-mix\(in srgb, var\(--color-nudge\) 12%, transparent\)/);
    expect(css).toMatch(/\.wf-today-nudge \{[^}]*color: var\(--color-nudge\)/);
  });

  it('brightens on hover: border .95, text nudge-2', () => {
    const css = rules(NEEDLES, 'base');
    expect(css).toMatch(/\.wf-today-nudge:hover \{[^}]*border-color: color-mix\(in srgb, var\(--color-nudge\) 95%, transparent\)[^}]*color: var\(--color-nudge-2\)/);
  });

  it('has no coral rule', () => {
    expect(rules(NEEDLES, 'base')).not.toMatch(/var\(--color-coral\)/);
  });
});
