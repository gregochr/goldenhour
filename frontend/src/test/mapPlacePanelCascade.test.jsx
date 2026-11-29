import { describe, it, expect } from 'vitest';
import { RULES, bodies, declared } from './cssRuleKit.js';

/**
 * The docked place panel's stylesheet, asserted against the REAL `index.css`
 * (docs/engineering/map-place-panel-plan.md K1 to K4, K6's scale; section 6 #6, #10).
 *
 * <p>Same method as `mapCalloutClampCascade.test.jsx` and the other cascade files: the suite runs with `css: false`,
 * so nothing else resolves what a class paints, and a dropped declaration would leave every component test (which
 * only sees the class NAME) green. It proves the rules are WRITTEN as intended, not that Chrome honours them; the
 * browser half is a measurement, recorded on the PR.
 */

describe('the panel\'s box (K1)', () => {
  it('is docked to the map\'s right edge, full height, 384px and never more than half the map', () => {
    expect(declared('.wf-place-panel', 'position')).toBe('absolute');
    expect(declared('.wf-place-panel', 'top')).toBe('0');
    expect(declared('.wf-place-panel', 'right')).toBe('0');
    expect(declared('.wf-place-panel', 'bottom')).toBe('0');
    expect(declared('.wf-place-panel', 'width')).toBe('min(384px, 50%)');
  });

  it('sits on the card\'s 1350 rung with a left border and a soft shadow, no tail', () => {
    expect(declared('.wf-place-panel', 'z-index')).toBe('1350');
    expect(declared('.wf-place-panel', 'border-left')).toContain('1px solid');
    expect(declared('.wf-place-panel', 'box-shadow')).not.toBeNull();
    expect(RULES.filter((r) => /wf-place-panel[^,]*(::before|::after)/.test(r.selector))).toHaveLength(0);
  });

  it('is a column of a fixed head, ONE scroller and fixed actions', () => {
    expect(declared('.wf-place-panel', 'display')).toBe('flex');
    expect(declared('.wf-place-panel', 'flex-direction')).toBe('column');
    expect(declared('.wf-place-head', 'flex')).toBe('none');
    expect(declared('.wf-place-actions', 'flex')).toBe('none');
    expect(declared('.wf-place-scroll', 'flex')).toBe('1 1 auto');
    expect(declared('.wf-place-scroll', 'min-height')).toBe('0');
    expect(declared('.wf-place-scroll', 'overflow-y')).toBe('auto');
    // A scroll that runs out must not pan the map underneath.
    expect(declared('.wf-place-scroll', 'overscroll-behavior')).toBe('contain');
  });

  it('keeps the name wrapping and the controls from ever wrapping (K3)', () => {
    expect(declared('.wf-place-title', 'min-width')).toBe('0');
    expect(declared('.wf-place-title b', 'overflow-wrap')).toBe('anywhere');
    expect(declared('.wf-place-controls', 'flex')).toBe('none');
    expect(declared('.wf-place-close', 'flex')).toBe('none');
  });

  it('paints no clamp, ellipsis or max-height anywhere on the panel (no anchoring ceiling)', () => {
    const panelRules = RULES.filter((r) => /\.wf-place-/.test(r.selector));
    expect(panelRules.length).toBeGreaterThan(10);
    for (const rule of panelRules) {
      expect(rule.body, rule.selector).not.toMatch(/max-height/);
      expect(rule.body, rule.selector).not.toMatch(/text-overflow/);
    }
  });
});

describe('the side-column scale (K6, defined in P1)', () => {
  const PROPS = {
    '--side-k': '10px',
    '--side-val': '11px',
    '--side-row': '13px',
    '--side-prose': '14px',
    '--side-title': '16px',
    '--side-radius': '9px',
  };

  it.each(Object.entries(PROPS))('%s is %s on the panel', (prop, value) => {
    expect(declared('.wf-place-panel', prop)).toBe(value);
  });

  it('targets are 44px by default and 34px only for a fine pointer with no coarse one anywhere', () => {
    expect(declared('.wf-place-panel', '--side-ctl-h')).toBe('44px');
    expect(declared('.wf-place-panel', '--side-row-h')).toBe('44px');
    const fine = '(pointer: fine) and (not (any-pointer: coarse))';
    expect(declared('.wf-place-panel', '--side-ctl-h', fine)).toBe('34px');
    expect(declared('.wf-place-panel', '--side-row-h', fine)).toBe('36px');
  });

  it('the media block sets only properties, so a coarse pointer keeps every target size', () => {
    const fine = bodies('.wf-place-panel', '(pointer: fine)');
    expect(fine).toHaveLength(1);
    const decls = fine[0].split(';').map((d) => d.trim()).filter(Boolean);
    expect(decls.every((d) => d.startsWith('--side-'))).toBe(true);
  });

  it('the actions are 34px-class buttons at radius 9, not pills; the title is 16px / 700', () => {
    expect(declared('.wf-place-actions button', 'min-height')).toBe('var(--side-ctl-h)');
    expect(declared('.wf-place-actions button', 'border-radius')).toBe('var(--side-radius)');
    expect(declared('.wf-place-actions button', 'font-size')).toBe('var(--side-row)');
    expect(declared('.wf-place-title b', 'font-size')).toBe('var(--side-title)');
    expect(declared('.wf-place-title b', 'font-weight')).toBe('700');
  });

  it('the close target follows the control height (44px coarse, 34px fine)', () => {
    expect(declared('.wf-place-close', 'width')).toBe('var(--side-ctl-h)');
    expect(declared('.wf-place-close', 'height')).toBe('var(--side-ctl-h)');
  });

  it('the labels are mono 10px / 600 / .1em and the values mono 11px', () => {
    expect(declared('.wf-place-panel .wf-callout-facts i', 'font-size')).toBe('var(--side-k)');
    expect(declared('.wf-place-panel .wf-callout-facts i', 'font-weight')).toBe('600');
    expect(declared('.wf-place-panel .wf-callout-facts i', 'letter-spacing')).toBe('0.1em');
    expect(declared('.wf-place-panel .wf-callout-facts', 'font-size')).toBe('var(--side-val)');
  });
});

describe('the write-up (K2)', () => {
  it('is IBM Plex Sans at the prose size, upright, never the serif italic', () => {
    expect(declared('.wf-place-panel .wf-callout-reason', 'font-family')).toBe('var(--font-sans)');
    expect(declared('.wf-place-panel .wf-callout-reason', 'font-style')).toBe('normal');
    expect(declared('.wf-place-panel .wf-callout-reason', 'font-size')).toBe('var(--side-prose)');
    expect(declared('.wf-place-panel .wf-callout-reason', 'line-height')).toBe('1.5');
  });

  it('puts the hide-comfort copy and the notes on the same prose rule', () => {
    for (const sel of ['.wf-place-panel .wf-callout-comfort', '.wf-place-panel .wf-callout-note']) {
      expect(declared(sel, 'font-family'), sel).toBe('var(--font-sans)');
      expect(declared(sel, 'font-size'), sel).toBe('var(--side-prose)');
      expect(declared(sel, 'line-height'), sel).toBe('1.5');
    }
  });

  it('leaves the phone card\'s serif italic prose alone', () => {
    expect(declared('.wf-callout-reason', 'font-family')).toBe('var(--font-serif)');
    expect(declared('.wf-callout-reason', 'font-style')).toBe('italic');
    expect(declared('.wf-callout-reason', 'font-size')).toBe('12.5px');
  });

  it('sets the topics as a line of mono text, with no pill fill', () => {
    expect(declared('.wf-callout-topics-line', 'font-family')).toBe('var(--font-mono)');
    expect(declared('.wf-callout-topics-line', 'background')).toBeNull();
    expect(declared('.wf-callout-topics-line', 'border-radius')).toBeNull();
  });
});

describe('the ring (K1, section 6 #6)', () => {
  it('is 2px in bone ink, two pulses, with no halo and no centre dot', () => {
    expect(declared('.wf-selmk--panel', 'box-shadow')).toBe('0 0 0 2px var(--color-plex-text)');
    expect(declared('.wf-selmk--panel', 'animation')).toBe('wf-selmk-pulse 600ms ease-out 2');
    expect(declared('.wf-selmk--panel::after', 'display')).toBe('none');
  });

  it('is static under reduced motion', () => {
    expect(declared('.wf-selmk--panel', 'animation', 'prefers-reduced-motion')).toBe('none');
  });

  it('leaves the phone ring as it was: gold 1.5px with its halo', () => {
    expect(declared('.wf-selmk', 'box-shadow')).toContain('1.5px rgba(201, 162, 75, 0.85)');
    expect(declared('.wf-selmk', 'animation')).toBeNull();
  });
});

describe('the bookmark icon (K3, section 6 #4)', () => {
  it('is lilac only when set, and borderless in both states', () => {
    expect(declared('.wf-fav--icon .wf-bookmark', 'color')).toBe('var(--color-plex-text-secondary)');
    expect(declared(".wf-fav--icon[data-starred='true'] .wf-bookmark", 'color')).toBe('var(--wf-yours)');
    expect(declared('.wf-fav.wf-fav--icon', 'border-color')).toBe('transparent');
    expect(declared(".wf-fav.wf-fav--icon[data-starred='true']", 'border-color')).toBe('transparent');
  });
});

describe('the right-hand and centred chrome clear the panel (K1, section 6 #10)', () => {
  it('defines the panel width on the pane while it is open, and nowhere else', () => {
    expect(declared('.wf-map-tab[data-place-panel="open"]', '--wf-place-w')).toBe('min(384px, 50%)');
    expect(RULES.filter((r) => /--wf-place-w\s*:/.test(r.body))).toHaveLength(1);
  });

  it.each([
    ['.wf-map-chrome-tr', 'right', 'calc(8px + var(--wf-place-w, 0px))'],
    ['.wf-map-tab .leaflet-right', 'right', 'var(--wf-place-w, 0px)'],
    ['.wf-map-scored-legend', 'right', 'calc(54px + var(--wf-place-w, 0px))'],
    ['.wf-map-empty', 'right', 'var(--wf-place-w, 0px)'],
    ['.wf-map-counts-footer', 'left', 'calc(50% - var(--wf-place-w, 0px) / 2)'],
  ])('%s reads --wf-place-w for %s', (selector, prop, value) => {
    expect(declared(selector, prop)).toBe(value);
  });

  it.each([
    ['.wf-map-chrome-tr', 'right 350ms ease'],
    ['.wf-map-tab .leaflet-right', 'right 350ms ease'],
    ['.wf-map-scored-legend', 'right 350ms ease'],
    ['.wf-map-empty', 'right 350ms ease'],
    ['.wf-map-counts-footer', 'left 350ms ease'],
  ])('%s slides with a 350ms transition', (selector, value) => {
    expect(declared(selector, 'transition')).toBe(value);
  });

  it('removes every one of those transitions under reduced motion', () => {
    const media = 'prefers-reduced-motion';
    const selectors = [
      '.wf-map-chrome-tr', '.wf-map-tab .leaflet-right', '.wf-map-scored-legend', '.wf-map-counts-footer',
      '.wf-map-empty',
    ];
    for (const selector of selectors) {
      expect(declared(selector, 'transition', media), selector).toBe('none');
    }
  });

  it('subtracts the panel from the width bounds of the controls it would crowd', () => {
    expect(declared('.wf-map-chrome-tr', 'max-width')).toBe('calc(100% - 68px - var(--wf-place-w, 0px))');
    expect(declared('.wf-map-tab .wf-map-chrome-tl', 'max-width'))
      .toBe('max(calc(100% - 308px - var(--wf-place-w, 0px)), 240px)');
    expect(declared('.wf-map-counts-footer', 'max-width')).toBe('calc(100% - 16px - var(--wf-place-w, 0px))');
    expect(declared('.wf-map-tab[data-place-panel="open"] .wf-map-chrome-bl', 'max-width'))
      .toBe('calc(100% - var(--wf-place-w) - 76px)');
  });

  it('bounds the left drilldowns the same way, never narrower than 280px', () => {
    expect(declared('.wf-win-panel', 'max-width')).toBe('max(calc(100% - 308px - var(--wf-place-w, 0px)), 280px)');
    expect(declared('.wf-bestbet-panel', 'max-width'))
      .toBe('max(calc(100% - 308px - var(--wf-place-w, 0px)), 280px)');
  });

  it('caps the attribution on its CORNER (whose containing block is the map), so it never reaches past the panel', () => {
    // A percentage on the control itself would resolve against a shrink-to-fit parent; on the corner it resolves
    // against the map frame, at any width (640 included).
    expect(declared('.wf-map-tab[data-place-panel="open"] .leaflet-right', 'max-width'))
      .toBe('calc(100% - var(--wf-place-w) - 8px)');
    const sel = '.wf-map-tab[data-place-panel="open"] .leaflet-control-attribution';
    expect(declared(sel, 'max-width')).toBe('min(360px, 100%)');
    expect(declared(sel, 'text-overflow')).toBe('ellipsis');
    expect(declared(sel, 'overflow')).toBe('hidden');
  });

  it('drops the top-right controls below the top-left group when the frame is too narrow for both beside the panel', () => {
    // `placePanelNarrow` (mapCallout.test.js) is the width rule: under 932px, which takes in a 768px tablet and the
    // 664px an Ask dock leaves a 1024px window. MapView sets the attribute; this rule is what it buys.
    expect(declared('.wf-map-tab[data-place-narrow="true"] .wf-map-chrome-tr', 'top'))
      .toBe('calc(var(--wf-chrome-tl-h, 36px) + 16px)');
  });

  it('leaves the scored-locations toast out while the panel is open on a narrow frame, so it never sits on the tide strip', () => {
    expect(declared('.wf-map-tab[data-place-narrow="true"] .wf-map-scored-legend', 'display')).toBe('none');
    // Only there: the wide frame keeps it, beside the panel.
    expect(declared('.wf-map-scored-legend', 'display')).toBeNull();
  });

  it('keeps the Lite bookmark upsell out of the scroller: a rigid sibling between the head and the body', () => {
    expect(declared('.wf-place-panel > .wf-pro-upsell-door', 'flex')).toBe('none');
  });

  it('the phone releases its own bounds exactly as before (the panel never opens there)', () => {
    expect(declared('.wf-map-tab .wf-map-chrome-tr', 'max-width', 'max-width: 639px')).toBe('none');
    expect(declared('.wf-map-tab .wf-map-scored-legend', 'right', 'max-width: 639px')).toBe('auto');
  });
});

describe('sharing Ask\'s column (K5)', () => {
  it('gives the dock a stage with the body and, over it, a slot that starts below the header', () => {
    expect(declared('.wf-ask-dock-stage', 'position')).toBe('relative');
    expect(declared('.wf-ask-dock-stage', 'flex')).toBe('1 1 auto');
    expect(declared('.wf-ask-dock-stage', 'min-height')).toBe('0');
    expect(declared('.wf-ask-dock-body', 'flex')).toBe('1 1 auto');
    expect(declared('.wf-ask-dock-body', 'min-height')).toBe('0');
    expect(declared('.wf-ask-dock-slot', 'position')).toBe('absolute');
    expect(declared('.wf-ask-dock-slot', 'inset')).toBe('0');
  });

  it('keeps the slot from swallowing presses while it is empty, and live for the panel in it', () => {
    expect(declared('.wf-ask-dock-slot', 'pointer-events')).toBe('none');
    expect(declared('.wf-ask-dock-slot > *', 'pointer-events')).toBe('auto');
  });

  it('does not make the aside a positioned box of its own (it is already sticky, a containing block)', () => {
    expect(declared('.wf-ask-dock', 'position')).toBeNull();
    expect(declared('.wf-ask-dock[data-sticky]', 'position')).toBe('sticky');
  });

  it('fills the slot instead of docking at the map\'s edge: no fixed width, no map-side border or shadow', () => {
    expect(declared('.wf-ask-dock-slot .wf-place-panel', 'position')).toBe('absolute');
    expect(declared('.wf-ask-dock-slot .wf-place-panel', 'inset')).toBe('0');
    expect(declared('.wf-ask-dock-slot .wf-place-panel', 'width')).toBe('auto');
    expect(declared('.wf-ask-dock-slot .wf-place-panel', 'border-left')).toBe('none');
    expect(declared('.wf-ask-dock-slot .wf-place-panel', 'box-shadow')).toBe('none');
    // Over the dock's own surface, not a blurred pane over the map.
    expect(declared('.wf-ask-dock-slot .wf-place-panel', 'background')).toBe('var(--color-plex-bg)');
  });

  it('moves the host without a box of its own, so the panel lays out as if it were its parent\'s child', () => {
    expect(declared('.wf-place-host', 'display')).toBe('contents');
  });

  it('draws the bar as one row with Back at the left and the pick stepper pushed right', () => {
    expect(declared('.wf-place-bar', 'display')).toBe('flex');
    expect(declared('.wf-place-bar', 'flex')).toBe('none');
    expect(declared('.wf-place-bar', 'justify-content')).toBe('space-between');
    expect(declared('.wf-place-pick', 'margin-left')).toBe('auto');
    // A step at either end of the answer is dimmed and does nothing.
    expect(declared('.wf-place-step[aria-disabled="true"]', 'cursor')).toBe('default');
  });

  it('takes its row and control sizes from the side-column scale (finger targets stay 44px under a coarse pointer)', () => {
    expect(declared('.wf-place-bar', 'min-height')).toBe('var(--side-row-h)');
    expect(declared('.wf-place-back', 'min-height')).toBe('var(--side-ctl-h)');
    expect(declared('.wf-place-step', 'min-width')).toBe('var(--side-ctl-h)');
  });
});
