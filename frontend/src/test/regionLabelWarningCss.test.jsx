import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  describe, it, expect, beforeAll, afterAll, afterEach,
} from 'vitest';

/**
 * The region label's warning line against the REAL `index.css` (weather-warnings-plan.md section 17.4 items 6 and 7).
 *
 * <p>What breaks if these fail: the tiny-frame (phone) 90px clip eats the warning line off a region label; the chip
 * inherits the label's uppercase, .6 ink or kicker size; or a fade (the warning lens, the hot-topic dim, Ask's) reaches a
 * region label and dims a level chip, which would put a level colour at a reduced contrast and break the style guide.
 * jsdom resolves specificity and source order, not custom properties or pseudo-classes, so declarations are read from the
 * rule text and the opacity is read from a real cascade.
 */

const INDEX_CSS = resolve(process.cwd(), 'src/index.css');

function cssText() {
  expect(existsSync(INDEX_CSS), `index.css not found at ${INDEX_CSS} — run vitest from frontend/`).toBe(true);
  return readFileSync(INDEX_CSS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Every top-level (non at-rule) block as {selector, body}. */
function rules() {
  const css = cssText();
  const out = [];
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
        out.push({ selector: css.slice(selectorStart, blockStart).trim(), body: css.slice(blockStart + 1, i) });
        selectorStart = i + 1;
      }
    }
  }
  return out.filter((r) => !r.selector.startsWith('@'));
}

const ruleFor = (selector) => rules().filter((r) => r.selector.split(',').map((s) => s.trim()).includes(selector)).at(-1)?.body;

describe('the tiny-frame (phone) clip release for a warning label', () => {
  it('releases the 90px box for data-warn, and the name takes the released width too (no "YORKSHIRE DA...")', () => {
    const box = ruleFor(".wf-maplab-region[data-warn][data-tiny='true']");
    expect(box).toMatch(/max-width:\s*none/);
    expect(box).toMatch(/overflow:\s*visible/);
    const sel = ".wf-maplab-region[data-warn][data-tiny='true'] .wf-maplab-region-name";
    const name = ruleFor(sel);
    expect(name).toMatch(/max-width:\s*none/);
    expect(name).toMatch(/overflow:\s*visible/);
    expect(name).toMatch(/display:\s*block/);
    expect(name).not.toMatch(/text-overflow:\s*ellipsis/);
    // The stood-down body's own name rule is overridden the same way when it carries a warning.
    const stood = ruleFor(".wf-maplab-standdown[data-warn][data-tiny='true'] .wf-maplab-standdown-name");
    expect(stood).toMatch(/max-width:\s*none/);
    expect(stood).toMatch(/overflow:\s*visible/);
  });

  it('comes after the generic tiny clip, at a higher specificity, so it wins', () => {
    const css = cssText();
    expect(css.indexOf(".wf-maplab-region[data-warn][data-tiny='true'] {"))
      .toBeGreaterThan(css.indexOf(".wf-maplab-region[data-tiny='true'] {"));
  });

  it('stacks the name and the warning lines in a centred column', () => {
    const body = ruleFor('.wf-maplab-region[data-warn]');
    expect(body).toMatch(/display:\s*flex/);
    expect(body).toMatch(/flex-direction:\s*column/);
    expect(body).toMatch(/align-items:\s*center/);
  });
});

describe('the chip opts out of the label body', () => {
  const chip = () => ruleFor('.wf-maplab-region-chip');

  it('is not uppercase, has no tracking, no text shadow, and is the meta size, not the label\'s kicker size', () => {
    expect(chip()).toMatch(/text-transform:\s*none/);
    expect(chip()).toMatch(/letter-spacing:\s*0/);
    expect(chip()).toMatch(/text-shadow:\s*none/);
    expect(chip()).toContain('font-size: var(--fs-meta)');
    expect(chip()).toContain('border-radius: var(--r-badge)');
  });

  it('sets no colour or background of its own: the level colour and ink are the chip\'s Tailwind classes', () => {
    expect(chip()).not.toMatch(/(^|[\s;{])color:/);
    expect(chip()).not.toMatch(/background/);
    expect(chip()).not.toMatch(/#(ca0a37|ff9900|ffe923)/i);
  });

  it('gives only the Yellow chip a dark 1px edge, so it never merges into warm heat', () => {
    const yellow = ruleFor(".wf-maplab-region-chip[data-level='YELLOW']");
    expect(yellow).toMatch(/box-shadow:\s*0 0 0 1px rgba\(/);
    expect(ruleFor(".wf-maplab-region-chip[data-level='AMBER']")).toBeUndefined();
    expect(ruleFor(".wf-maplab-region-chip[data-level='RED']")).toBeUndefined();
  });

  it('leaves the count in the label\'s own family, with no level colour', () => {
    const count = ruleFor('.wf-maplab-region-count');
    expect(count).toMatch(/text-transform:\s*none/);
    expect(count).not.toMatch(/#(ca0a37|ff9900|ffe923)/i);
  });
});

describe('no fade reaches a region label (plan 17.4 item 7)', () => {
  const FADES = ['data-warn-lens', 'data-topic-selected', "data-ask='fade'", 'data-ask="fade"', 'data-ask]'];

  it('names no region label or region chip in any rule that carries a fade attribute', () => {
    const offenders = rules().filter((r) => (
      FADES.some((f) => r.selector.includes(f)) && /wf-maplab-region/.test(r.selector)
    ));
    expect(offenders.map((r) => r.selector)).toEqual([]);
  });

  it('declares no opacity on a region label, its chip or its count', () => {
    const own = rules().filter((r) => /wf-maplab-region(-chip|-count|-warn|-warns|-name)?(\[|\s|,|$)/.test(r.selector));
    expect(own.length).toBeGreaterThan(0);
    own.forEach((r) => expect(r.body).not.toMatch(/opacity/));
  });

  describe('through the real cascade', () => {
    let style;
    beforeAll(() => {
      style = document.createElement('style');
      style.textContent = rules()
        .filter((r) => /wf-maplab|wf-map-tab/.test(r.selector))
        .map((r) => `${r.selector} {${r.body}}`).join('\n');
      document.head.appendChild(style);
    });
    afterAll(() => style.remove());
    afterEach(() => { document.body.innerHTML = ''; });

    it('reads opacity 1 for the label and its chip under the lens, a selected topic and an Ask fade together', () => {
      const pane = document.createElement('div');
      pane.className = 'wf-map-tab';
      pane.setAttribute('data-warn-lens', 'true');
      pane.setAttribute('data-topic-selected', 'true');
      pane.setAttribute('data-ask', 'fade');
      const layer = document.createElement('div');
      layer.className = 'wf-maplab-layer';
      const label = document.createElement('span');
      label.className = 'wf-maplab-region';
      label.setAttribute('data-warn', 'true');
      label.setAttribute('data-ask', 'fade');
      label.innerHTML = '<span class="wf-maplab-region-name">N</span><span class="wf-maplab-region-warns">'
        + '<span class="wf-maplab-region-warn"><span class="wf-maplab-region-chip" data-level="YELLOW">Yellow rain</span>'
        + '<span class="wf-maplab-region-count">9 of 31 places</span></span></span>';
      layer.appendChild(label);
      pane.appendChild(layer);
      document.body.appendChild(pane);
      [label, ...label.querySelectorAll('*')].forEach((el) => {
        expect(getComputedStyle(el).opacity).toBe('1');
      });
    });
  });
});
