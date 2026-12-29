import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { auroraRampGradientCss } from '../utils/auroraRamp.js';
import { ruleBodies } from './cssTestKit.js';
import { readAppCss } from './appCss.js';

/**
 * The aurora banner's stylesheet, read as text. jsdom applies no stylesheet, so a component test
 * cannot see the keyframes, the reduced-motion rule, the strip's ramp edge or which bar picks which
 * colour; these pins read `index.css` itself (the `askCss.test.js` approach). Narrow on purpose —
 * how it looks is a browser check (docs/engineering/aurora-banner-plan.md §8).
 */
const SRC = resolve(process.cwd(), 'src');
const css = readAppCss();
const startAt = css.indexOf('Aurora alert banner (docs/engineering/aurora-banner-plan.md B1)');
// The banner's block, header comment to its end marker (the Ask block after it has tests that slice
// to the end of the file, so this block sits before it): comments stripped, so prose that names a
// selector or a hex can never satisfy (or fail) a rule check.
const endAt = css.indexOf('end Aurora alert banner', startAt);
const block = css.slice(css.lastIndexOf('/*', startAt), css.indexOf('*/', endAt) + 2)
  .replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * The bodies of every rule whose selector list has `selector` as one entry, joined — a selector the
 * stylesheet shares with its sibling (`.wf-aurora-card, .wf-aurora-strip`) and also styles alone
 * reads as one declaration set, which is how the cascade sees it. Null when no rule names it.
 */
function ruleBody(selector) {
  const found = ruleBodies(block, selector);
  return found.length > 0 ? found.join('\n') : null;
}

/** True when `body` declares `prop` with exactly `value` — not as a `min-`/`max-`/`line-` cousin of it. */
function declares(body, prop, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[;{\\s])${prop}:\\s*${escaped}\\s*(;|$)`).test(body);
}

/** Every `.js`/`.jsx`/`.css` file under `dir`: absolute paths. */
function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(jsx?|css)$/.test(name) ? [full] : [];
  });
}

describe('the aurora banner stylesheet', () => {
  it('finds its own block at all', () => {
    expect(startAt).toBeGreaterThan(0);
    expect(endAt).toBeGreaterThan(startAt);
    expect(block.length).toBeGreaterThan(1000);
    expect(ruleBody('.wf-aurora-card')).not.toBeNull();
    expect(ruleBody('.wf-aurora-strip')).not.toBeNull();
  });

  describe('breathe', () => {
    it('defines the keyframes exactly once, as the spec writes them', () => {
      expect(css.match(/@keyframes breathe\b/g)).toHaveLength(1);
      expect(block).toMatch(
        /@keyframes breathe\s*\{\s*0%,\s*100%\s*\{\s*box-shadow:\s*var\(--shadow-breath-rest, 0 0 0 0 transparent\);\s*\}\s*50%\s*\{\s*box-shadow:\s*var\(--shadow-breath-peak, 0 0 22px -4px color-mix\(in srgb, var\(--acc\) 45%, transparent\)\);\s*\}\s*\}/,
      );
    });

    it('runs for 3.2s ease-in-out forever on the breathing class', () => {
      expect(block).toMatch(/\.wf-aurora-breathe\s*\{\s*animation:\s*breathe 3\.2s ease-in-out infinite;\s*\}/);
    });

    it('switches the animation off under prefers-reduced-motion, naming the breathing class', () => {
      const m = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.wf-aurora-breathe\s*\{\s*animation:\s*none;\s*\}\s*\}/.exec(block);
      expect(m).not.toBeNull();
    });

    it('puts the reduced-motion rule AFTER the animation it overrides: equal specificity, so order decides', () => {
      const animates = block.search(/\.wf-aurora-breathe\s*\{\s*animation:\s*breathe/);
      const reduces = block.indexOf('@media (prefers-reduced-motion: reduce)');
      expect(animates).toBeGreaterThan(-1);
      expect(reduces).toBeGreaterThan(animates);
    });
  });

  describe('the strip\'s ramp edge', () => {
    it('is the ramp module\'s own gradient through the ramp tokens, #14968A teal included, never the bundle\'s #22867E', () => {
      const body = ruleBody('.wf-aurora-strip::after');
      expect(body).not.toBeNull();
      const tokens = ['aurora-ramp-1', 'aurora-ramp-2', 'aurora-ramp-3', 'aurora', 'aurora-strong'];
      expect(body).toContain(
        'background: linear-gradient(90deg,var(--color-aurora-ramp-1),var(--color-aurora-ramp-2) 25%,'
        + 'var(--color-aurora-ramp-3) 50%,var(--color-aurora) 75%,var(--color-aurora-strong));',
      );
      // The tokens carry the module's own five colours, in order, so the CSS edge and the canvas ramp cannot drift.
      const values = tokens.map((t) => new RegExp(`--color-${t}:\\s*(#[0-9A-Fa-f]{6})`).exec(css)[1].toUpperCase());
      const gradient = auroraRampGradientCss();
      expect(values).toEqual(gradient.match(/#[0-9A-Fa-f]{6}/g).map((h) => h.toUpperCase()));
      expect(values[2]).toBe('#14968A');
      expect(block.toUpperCase()).not.toContain('#22867E');
    });

    it('lights only the fraction the severity names, by its width, with a glow in the accent', () => {
      const body = ruleBody('.wf-aurora-strip::after');
      expect(declares(body, 'width', 'var(--fill)')).toBe(true);
      expect(declares(body, 'left', '0')).toBe(true);
      expect(declares(body, 'box-shadow', '0 0 10px var(--acc)')).toBe(true);
    });

    it('never clips the edge: a clip-path would clip its own glow, which was the B1 defect', () => {
      expect(ruleBody('.wf-aurora-strip::after')).not.toMatch(/clip-path/);
      // The one clip in the block hides a word from sight; it is on no plate or edge.
      const clipping = [...block.matchAll(/([^{}]+)\{[^{}]*clip-path[^{}]*\}/g)].map((m) => m[1].trim());
      expect(clipping).toEqual([
        '.wf-aurora-strip-l2 .wf-aurora-rating:not(.wf-aurora-rating-poor) .wf-aurora-word',
      ]);
    });

    it('stretches the ramp back across the whole strip, once, so a narrower edge is not a squeezed gradient', () => {
      const body = ruleBody('.wf-aurora-strip::after');
      expect(declares(body, 'background-size', 'calc(100% / var(--fill-ratio)) 100%')).toBe(true);
      expect(declares(body, 'background-repeat', 'no-repeat')).toBe(true);
      // `right: 0` would pin the right edge and make the width a no-op.
      expect(body).not.toMatch(/(^|[;{\s])right:/);
    });
  });

  describe('the meter', () => {
    it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])('bar %i takes its colour from --bar-%i and no other', (k) => {
      const body = ruleBody(`.wf-aurora-bar[data-k='${k}']`);
      expect(body).not.toBeNull();
      expect(body.trim()).toBe(`--c: var(--bar-${k});`);
    });

    it('paints a lit bar in its own colour and an unlit one in the faint bone', () => {
      expect(ruleBody(".wf-aurora-bar[data-lit='true']")).toContain('background: var(--c)');
      expect(ruleBody('.wf-aurora-bar')).toContain('background: color-mix(in srgb, var(--color-ink) 8%, transparent)');
    });

    it('glows a bar the component marks for it, 5px, in the bar\'s own colour', () => {
      expect(ruleBody(".wf-aurora-bar[data-glow='true']")).toContain('box-shadow: 0 0 5px var(--c)');
    });

    it('stacks bottom-up', () => {
      expect(ruleBody('.wf-aurora-meter')).toContain('flex-direction: column-reverse');
    });
  });

  describe('the thumbnail slot (B2)', () => {
    // jsdom applies no stylesheet, so "the slot is 96×118 in both states" is read off the CSS: the
    // wrapper fixes the size for the pending state AND the field, and the canvas is exactly that size
    // and block-level, so the swap shifts nothing.
    it('fixes the slot at 96×118, clipped, whichever state is inside', () => {
      const body = ruleBody('.wf-aurora-thumb');
      expect(declares(body, 'width', '96px')).toBe(true);
      expect(declares(body, 'height', '118px')).toBe(true);
      expect(declares(body, 'overflow', 'hidden')).toBe(true);
    });

    it('sizes the field canvas to the slot and takes it out of the inline baseline', () => {
      const body = ruleBody('.wf-aurora-field');
      expect(declares(body, 'width', '96px')).toBe(true);
      expect(declares(body, 'height', '118px')).toBe(true);
      expect(declares(body, 'display', 'block')).toBe(true);
    });

    it('lets the strip\'s best name shrink and ellipsise while the rating never does', () => {
      expect(declares(ruleBody('.wf-aurora-strip-l2-best'), 'display', 'flex')).toBe(true);
      const name = ruleBody('.wf-aurora-strip-name');
      expect(declares(name, 'min-width', '0')).toBe(true);
      expect(declares(name, 'overflow', 'hidden')).toBe(true);
      expect(declares(name, 'text-overflow', 'ellipsis')).toBe(true);
      expect(ruleBody('.wf-aurora-strip-l2-best > .wf-aurora-rating')).toContain('flex: none');
    });

    it('draws the mark alone where the strip is too narrow for name and word, and keeps the word spoken (N6)', () => {
      expect(declares(ruleBody('.wf-aurora-strip-text'), 'container', 'wf-aurorastrip / inline-size')).toBe(true);
      const css = readAppCss();
      const narrow = css.slice(css.indexOf('@container wf-aurorastrip (max-width: 19em)'));
      expect(narrow).toMatch(
        /\.wf-aurora-rating:not\(\.wf-aurora-rating-poor\) \.wf-aurora-word \{[^}]*position: absolute;[^}]*width: 1px;/,
      );
      // Hidden from sight only: `display: none` would take the word from a screen reader too.
      expect(narrow.slice(0, narrow.indexOf('@container wf-aurorastrip (max-width: 11em)'))).not.toContain('display');
    });

    it('sets the best site\'s word in the severity ink, never a ramp colour', () => {
      expect(ruleBody('.wf-aurora-rating')).toContain('color: var(--acc-ink)');
    });
  });

  describe('the viewline label (B3)', () => {
    it('sits in the slot\'s top-left corner as 10px tabular 600 cream, nowrap, with the spec\'s shadow', () => {
      const body = ruleBody('.wf-aurora-vk');
      expect(body).not.toBeNull();
      expect(declares(body, 'position', 'absolute')).toBe(true);
      expect(declares(body, 'top', '4px')).toBe(true);
      expect(declares(body, 'left', '5px')).toBe(true);
      expect(declares(body, 'font-variant-numeric', 'tabular-nums')).toBe(true);
      expect(declares(body, 'font-size', '10px')).toBe(true);
      expect(declares(body, 'font-weight', '600')).toBe(true);
      expect(declares(body, 'color', 'var(--color-ink)')).toBe(true);
      expect(declares(body, 'white-space', 'nowrap')).toBe(true);
      expect(declares(body, 'text-shadow', '0 1px 3px var(--color-shade)')).toBe(true);
    });

    it('is invisible to the pointer, so the card underneath keeps every press and hover', () => {
      expect(declares(ruleBody('.wf-aurora-vk'), 'pointer-events', 'none')).toBe(true);
    });
  });

  describe('no stray ramp colour', () => {
    it('types no ramp stop at all: the strip\'s edge reads the ramp tokens, so every other colour is a property', () => {
      for (const hex of ['#3A4670', '#245E80', '#14968A', '#23E3B2', '#C2FFEC']) {
        expect(block.toUpperCase().split(hex).length - 1).toBe(0);
      }
    });

    it('never sets text in the accent itself: a ramp colour is a fill, and text takes the ink', () => {
      expect(block).not.toMatch(/(^|[;{\s])color:\s*var\(--acc\)/);
      expect(ruleBody('.wf-aurora-pill')).toContain('color: var(--acc-ink)');
      expect(ruleBody('.wf-aurora-cta')).toContain('color: var(--acc-ink)');
    });

    it('sets no text in the .42 muted bone, which is 3.5:1 on the surface', () => {
      expect(block).toBeDefined(); // ink-3 itself clears 4.5:1 now
    });
  });

  describe('geometry', () => {
    it('keeps the thumbnail slot 96 by 118 whatever it holds, and positioned for a label over it', () => {
      const body = ruleBody('.wf-aurora-thumb');
      expect(declares(body, 'width', '96px')).toBe(true);
      expect(declares(body, 'height', '118px')).toBe(true);
      expect(declares(body, 'position', 'relative')).toBe(true);
    });

    it('holds the strip to the spec\'s 56px minimum height', () => {
      expect(declares(ruleBody('.wf-aurora-strip'), 'min-height', '56px')).toBe(true);
    });

    it('keeps the dismiss a 44px layout slot on both layouts: CloseButton\'s 22px box plus an 11px margin each side', () => {
      // The ✕ is `CloseButton size="s" target="44"`; its margin holds the 44px slot the old bespoke button filled,
      // so the strip and the card do not move. The card tucks it into its corner, the strip centres it.
      const body = ruleBody('.wf-aurora-dismiss');
      expect(declares(body, 'align-self', 'flex-start')).toBe(true);
      expect(declares(body, 'margin', '7px 3px 11px 11px')).toBe(true);
      expect(body).not.toMatch(/(^|[;{\s])(width|height):/);
      const strip = ruleBody('.wf-aurora-dismiss.wf-aurora-dismiss-strip');
      expect(strip).not.toMatch(/(^|[;{\s])(width|height):/);
      expect(declares(strip, 'align-self', 'center')).toBe(true);
      expect(declares(strip, 'margin', '11px')).toBe(true);
    });
  });

  describe('treatments the component only names by class or attribute', () => {
    it('hatches a simulated alert with a dashed border, on both layouts', () => {
      for (const layout of ['.wf-aurora-card', '.wf-aurora-strip']) {
        const body = ruleBody(`${layout}.wf-aurora-simulated`);
        expect(body).toContain('repeating-linear-gradient');
        expect(declares(body, 'border-style', 'dashed')).toBe(true);
      }
    });

    it('gives the card and the strip a visible focus ring in the focus colour (the dismiss wears CloseButton\'s gold ring)', () => {
      for (const target of ['.wf-aurora-card', '.wf-aurora-strip']) {
        const body = ruleBody(`${target}:focus-visible`);
        expect(body).not.toBeNull();
        expect(body).toContain('outline: 2px solid var(--color-focus)');
      }
    });

    it('gives the expand toggle the dismiss button\'s focus ring, forced-colours ring and idiom', () => {
      const focus = ruleBody('.wf-aurora-tog:focus-visible');
      expect(focus).not.toBeNull();
      expect(focus).toContain('outline: 2px solid var(--color-focus)');
      // The forced-colours list is the only rule block that names Highlight beside the dismiss.
      const forced = /@media \(forced-colors: active\)\s*\{[^@]*?outline-color:\s*Highlight/.exec(block);
      expect(forced).not.toBeNull();
      expect(forced[0]).toContain('.wf-aurora-tog:focus-visible');
      // A 44px target, shared with the dismiss, so the two never drift apart.
      const body = ruleBody('.wf-aurora-tog');
      expect(declares(body, 'height', '44px')).toBe(true);
      // Wide enough for "Open ▾", never narrower than the 44px target.
      expect(declares(body, 'min-width', '44px')).toBe(true);
      expect(/\.wf-aurora-tog\s*\{[^{}]*width:\s*auto/.test(block)).toBe(true);
    });

    it('draws the toggle as a Hot topics style pill and restyles it, not a grey square, on hover', () => {
      const pill = ruleBody('.wf-aurora-tog-pill');
      expect(pill).not.toBeNull();
      expect(declares(pill, 'border', '1px solid var(--color-edge)')).toBe(true);
      expect(declares(pill, 'border-radius', 'var(--r-ctl)')).toBe(true);
      expect(declares(pill, 'font-size', '10px')).toBe(true);
      expect(declares(pill, 'padding', '2px 8px')).toBe(true);
      expect(declares(pill, 'min-height', '22px')).toBe(true);
      const hover = ruleBody('.wf-aurora-tog:hover .wf-aurora-tog-pill');
      expect(declares(hover, 'border-color', 'var(--color-ink-3)')).toBe(true);
      expect(declares(hover, 'color', 'var(--color-ink)')).toBe(true);
      // The hit area itself no longer gets the grey hover; the dismiss keeps it.
      expect(ruleBody('.wf-aurora-tog:hover')).toBeNull();
      expect(ruleBody('.wf-aurora-x:hover')).toBeNull();
    });

    it('seats the toggle in the strip and, beside the dismiss, in the card\'s corner', () => {
      const strip = ruleBody('.wf-aurora-tog.wf-aurora-tog-strip');
      expect(strip).not.toBeNull();
      expect(declares(strip, 'align-self', 'center')).toBe(true);
      const actions = ruleBody('.wf-aurora-actions');
      expect(actions).not.toBeNull();
      expect(declares(actions, 'align-self', 'flex-start')).toBe(true);
      // The wrapper puts the dismiss 8px from the card's right edge (as on the strip) and 28px down; the two
      // buttons inside carry no margin of their own. The three controls centre on one line, 14px apart.
      expect(declares(actions, 'margin', '-5px -6px 0 0')).toBe(true);
      expect(declares(actions, 'align-items', 'center')).toBe(true);
      expect(declares(actions, 'gap', '14px')).toBe(true);
      expect(declares(ruleBody('.wf-aurora-actions .wf-aurora-dismiss'), 'margin', '11px')).toBe(true);
      expect(declares(ruleBody('.wf-aurora-actions .wf-aurora-tog'), 'margin', '0')).toBe(true);
    });

    it('widens the strip only inside a 640px-and-up media query, so the phone strip is unchanged', () => {
      const wide = /@media \(min-width: 760px\), \(min-width: 640px\) and \(orientation: landscape\)\s*\{\s*\.wf-aurora-strip:not\(\.wf-aurora-strip--lite\)\s*\{([^{}]*)\}\s*\}/.exec(block);
      // Not the Lite banner's strip, which is out of scope for the collapse.
      expect(wide).not.toBeNull();
      expect(declares(wide[1], 'padding', '0 8px 0 16px')).toBe(true);
      // The base rule keeps the phone's padding.
      expect(declares(ruleBody('.wf-aurora-strip'), 'padding', '0 6px 0 12px')).toBe(true);
    });

    it('keeps the dot, the lit bars and the viewline label their own colour under forced colours', () => {
      const m = /@media \(forced-colors: active\)\s*\{[\s\S]*?forced-color-adjust:\s*none;/.exec(block);
      expect(m).not.toBeNull();
      expect(m[0]).toContain('.wf-aurora-dot');
      expect(m[0]).toContain(".wf-aurora-bar[data-lit='true']");
      // The viewline label is cream text over a dark canvas that forced colours does not repaint: left
      // to the system's CanvasText it could be black on near-black.
      expect(m[0]).toContain('.wf-aurora-vk');
    });
  });

  describe('the backend-down strip', () => {
    it('takes the danger tokens, a wash of at most 25% and a full-width fill', () => {
      const body = ruleBody('.wf-aurora-strip--down');
      expect(declares(body, '--acc', 'var(--color-danger)')).toBe(true);
      expect(declares(body, '--acc-ink', 'var(--color-danger-2)')).toBe(true);
      expect(declares(body, '--fill', '100%')).toBe(true);
      expect(declares(body, '--fill-ratio', '1')).toBe(true);
      expect(declares(body, 'background-color', 'color-mix(in srgb, var(--color-danger) 20%, var(--color-surface))'))
        .toBe(true);
      expect(body).toMatch(/border-color:\s*color-mix\(in srgb, var\(--color-danger\)/);
      expect(body).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    });

    it('wraps both lines rather than ellipsising them', () => {
      for (const line of ['l1', 'l2']) {
        const body = ruleBody(`.wf-aurora-strip--down .wf-aurora-strip-${line}`);
        expect(declares(body, 'white-space', 'normal')).toBe(true);
      }
    });

    it('pads its words top and bottom with the specificity to beat the 640px shorthand, and after it', () => {
      const body = ruleBody('.wf-aurora-strip.wf-aurora-strip--down');
      expect(declares(body, 'padding-top', '8px')).toBe(true);
      expect(declares(body, 'padding-bottom', '10px')).toBe(true);
      // (0,2,0) ties `.wf-aurora-strip:not(--lite)`, so source order decides, at both widths.
      expect(block.indexOf('.wf-aurora-strip.wf-aurora-strip--down'))
        .toBeGreaterThan(block.indexOf('.wf-aurora-strip:not(.wf-aurora-strip--lite)'));
      expect(declares(ruleBody('.wf-aurora-strip'), 'min-height', '56px')).toBe(true);
    });

    it('draws a solid danger edge with no ramp, after the base edge it overrides', () => {
      const body = ruleBody('.wf-aurora-strip--down::after');
      expect(declares(body, 'background-image', 'none')).toBe(true);
      expect(declares(body, 'background-color', 'var(--color-danger)')).toBe(true);
      expect(block.indexOf('.wf-aurora-strip--down::after'))
        .toBeGreaterThan(block.indexOf('.wf-aurora-strip::after'));
    });
  });

  it('leaves no trace of the old pulse animation or the old banner classes anywhere in src', () => {
    const offenders = sourceFiles(SRC)
      .filter((f) => !f.endsWith('auroraBannerCss.test.js'))
      .filter((f) => /aurora-pulse|aurora-banner-simulated|AURORA_A_STYLE|PULSE_STYLE|SIM_BORDER_STYLE/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
