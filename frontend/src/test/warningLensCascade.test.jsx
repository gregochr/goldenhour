import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  describe, it, expect, beforeAll, afterAll, afterEach,
} from 'vitest';

/**
 * What the warning lens's fade does to a chip, asserted against the REAL `index.css` (weather-warnings-plan.md section
 * 16.6, WW3; the technique and its limits are `mapTopicDimCascade.test.jsx`'s and `askMapCascade.test.jsx`'s).
 *
 * <p>The fade is a specificity question in four places: it must not override Ask's .25 fade, it must beat the topic dim
 * (.5) and the coastal-miss .72, it must restore on hover, focus and the selected place, and it must never reach
 * anything that is not a map chip, a `WarningChip` above all. The fade is on the chip's PARTS (the ring, the swatch, the
 * tide glyph) and its text is set to a muted ink, because axe counts opacity in contrast: a chip at .3 would fail AA on
 * its own name. jsdom resolves specificity and source order; it does not match {@code :hover} or
 * {@code :focus-visible} or resolve custom properties, so those restores are pinned as exclusions in the selector text.
 */

const INDEX_CSS = resolve(process.cwd(), 'src/index.css');

/** Every top-level rule whose selector mentions {@code needle}, comments stripped, brace-depth aware. */
function sliceRules(needle) {
  expect(existsSync(INDEX_CSS), `index.css not found at ${INDEX_CSS} — run vitest from frontend/`).toBe(true);
  const css = readFileSync(INDEX_CSS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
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
  return rules;
}

let style;
beforeAll(() => {
  const rules = [
    ...sliceRules('wf-maplab-chip'), ...sliceRules('wf-maplab-pick'), ...sliceRules('wf-bsc'),
    ...sliceRules('wf-fav-mark'), ...sliceRules('wf-topics'), ...sliceRules('wf-tch'), ...sliceRules('wf-topic-alone'),
  ].join('\n');
  expect(rules).toContain('data-warn-lens');
  style = document.createElement('style');
  style.textContent = rules;
  document.head.appendChild(style);
});
afterAll(() => style.remove());
afterEach(() => { document.body.innerHTML = ''; });

/** A chip inside the label layer inside the pane, as the app renders it, with the parts a chip carries. */
function chip(attrs = {}, { lens = true, topic = false, className = 'wf-maplab-chip' } = {}) {
  const pane = document.createElement('div');
  pane.className = 'wf-map-tab';
  if (lens) pane.setAttribute('data-warn-lens', 'true');
  if (topic) pane.setAttribute('data-topic-selected', 'true');
  const layer = document.createElement('div');
  layer.className = 'wf-maplab-layer';
  const el = document.createElement('button');
  el.className = className;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.innerHTML = '<i class="wf-maplab-chip-m"></i><span class="wf-fav-mark"></span><b class="wf-maplab-chip-n">N</b>'
    + '<svg class="wf-maplab-chip-tw"></svg><em class="wf-maplab-chip-r">3</em>'
    + '<svg class="wf-bsc-bolt"></svg><b class="wf-bsc-n">B</b><em class="wf-bsc-h">3 m</em>'
    + '<span class="wf-topic-badges"></span>';
  layer.appendChild(el);
  pane.appendChild(layer);
  document.body.appendChild(pane);
  return el;
}
const opacityOf = (el) => getComputedStyle(el).opacity;
const part = (el, selector) => el.querySelector(selector);
const PARTS = ['.wf-maplab-chip-m', '.wf-maplab-chip-tw', '.wf-fav-mark', '.wf-bsc-bolt', '.wf-topic-badges'];

describe('badges alone OUTSIDE the picked-out warning', () => {
  it('fade to .3 like the badges inside a chip, and are restored selected, hovered or focused', () => {
    const alone = (attrs) => chip(attrs, { className: 'wf-topic-alone' });
    expect(opacityOf(alone({ 'data-warn': 'out' }))).toBe('0.3');
    expect(opacityOf(alone({ 'data-warn': 'in' }))).not.toBe('0.3');
    expect(opacityOf(alone({ 'data-warn': 'out', 'data-selected': 'true' }))).not.toBe('0.3');
    expect(opacityOf(alone({ 'data-warn': 'out', 'data-ask': 'fade' }))).toBe('0.25');
    expect(opacityOf(chip({ 'data-warn': 'out' }, { lens: false, className: 'wf-topic-alone' }))).not.toBe('0.3');
  });
});

describe('an ordinary chip OUTSIDE the picked-out warning', () => {
  it('fades its swatch, tide glyph and bookmark mark to .3, not the chip itself (so its text still passes AA)', () => {
    const el = chip({ 'data-warn': 'out' });
    for (const selector of PARTS) expect(opacityOf(part(el, selector))).toBe('0.3');
    expect(opacityOf(el)).not.toBe('0.3');
  });

  it('quietens its ring and sets its text to the muted ink, in the rule text (jsdom does not resolve the token)', () => {
    const rules = sliceRules('data-warn').filter((r) => r.includes('wf-maplab-chip-n'));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).toContain('var(--color-ink-2)');
    expect(sliceRules('data-warn').some((r) => r.includes('box-shadow'))).toBe(true);
  });

  it('is not faded without the lens on the pane, or when it is inside', () => {
    for (const selector of PARTS) {
      expect(opacityOf(part(chip({ 'data-warn': 'out' }, { lens: false }), selector))).not.toBe('0.3');
      expect(opacityOf(part(chip({ 'data-warn': 'in' }), selector))).not.toBe('0.3');
      expect(opacityOf(part(chip({}), selector))).not.toBe('0.3');
    }
  });

  it('⚠️ a coastal miss outside the warning reads 1, not .72: the warning\'s fade wins, once', () => {
    expect(opacityOf(chip({ 'data-tide': 'miss' }, { lens: false }))).toBe('0.72');
    expect(opacityOf(chip({ 'data-tide': 'miss', 'data-warn': 'in' }))).toBe('0.72');
    expect(opacityOf(chip({ 'data-tide': 'miss', 'data-warn': 'out' }))).toBe('1');
  });

  it('⚠️ the topic dim touches no data-warn chip: not twice on an outside one, not at all on a covered one', () => {
    expect(opacityOf(chip({ 'data-warn': 'out' }, { topic: true }))).not.toBe('0.5');
    // While the lens is on, the topic dim touches no chip that carries data-warn: a covered chip keeps full strength.
    expect(opacityOf(chip({ 'data-warn': 'in' }, { topic: true }))).not.toBe('0.5');
    expect(opacityOf(chip({ 'data-warn': 'in', 'data-tide': 'miss' }, { topic: true }))).toBe('0.72');
    // Without the lens a chip has no data-warn and the dim is as it always was.
    expect(opacityOf(chip({}, { topic: true }))).toBe('0.5');
  });

  it('⚠️ Ask\'s fade wins when both apply: the chip reads .25 and the warning\'s parts are left alone', () => {
    const el = chip({ 'data-warn': 'out', 'data-ask': 'fade' });
    expect(opacityOf(el)).toBe('0.25');
    for (const selector of PARTS) expect(opacityOf(part(el, selector))).not.toBe('0.3');
  });

  it('never fades an Ask pick', () => {
    const el = chip({ 'data-warn': 'out', 'data-ask': 'pick' }, { className: 'wf-maplab-chip wf-maplab-pick' });
    for (const selector of PARTS) expect(opacityOf(part(el, selector))).not.toBe('0.3');
    expect(opacityOf(el)).not.toBe('0.25');
  });

  it('is restored on the selected place', () => {
    const el = chip({ 'data-warn': 'out', 'data-selected': 'true' });
    for (const selector of PARTS) expect(opacityOf(part(el, selector))).not.toBe('0.3');
  });

  it('names hover and keyboard focus as exclusions in every fading selector, so they restore it', () => {
    const fading = sliceRules('data-warn').filter((r) => r.includes('data-warn-lens'));
    expect(fading.length).toBeGreaterThan(0);
    for (const rule of fading) {
      expect(rule).toContain(':not(:hover)');
      expect(rule).toContain(':not(:focus-visible)');
      expect(rule).toContain(":not([data-selected='true'])");
      expect(rule).toContain(':not([data-ask])');
    }
  });

  it('stood and big-seas chips fade by their own parts and rings', () => {
    const stood = chip({ 'data-warn': 'out' }, { className: 'wf-maplab-chip wf-maplab-stood' });
    expect(opacityOf(stood)).not.toBe('0.3');
    const seas = chip({ 'data-warn': 'out' }, { className: 'wf-maplab-chip wf-bsc' });
    expect(opacityOf(part(seas, '.wf-bsc-bolt'))).toBe('0.3');
  });
});

describe('the order of the four fades: Ask .25 < warning .3 < topic .5 < tide miss .72', () => {
  it('reads that way from the stylesheet', () => {
    const ask = Number(opacityOf(chip({ 'data-ask': 'fade' })));
    const warn = Number(opacityOf(part(chip({ 'data-warn': 'out' }), '.wf-maplab-chip-m')));
    const topic = Number(opacityOf(chip({}, { topic: true })));
    const miss = Number(opacityOf(chip({ 'data-tide': 'miss' }, { lens: false })));
    expect([ask, warn, topic, miss]).toEqual([0.25, 0.3, 0.5, 0.72]);
  });
});

describe('what the fade can never reach', () => {
  it('every rule that fades on data-warn is scoped under the label layer\'s chips, so a WarningChip never matches', () => {
    const rules = sliceRules('data-warn').filter((r) => r.includes('data-warn-lens'));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).toMatch(/\.wf-maplab-layer \.(wf-maplab-chip|wf-topic-alone)/);
  });

  it('a WarningChip, even one carrying data-warn inside the lens pane, is untouched', () => {
    const pane = document.createElement('div');
    pane.className = 'wf-map-tab';
    pane.setAttribute('data-warn-lens', 'true');
    const warningChip = document.createElement('span');
    warningChip.setAttribute('data-testid', 'warning-chip');
    warningChip.setAttribute('data-warn', 'out');
    warningChip.className = 'inline-flex rounded px-1.5 bg-[#ffe923] text-black';
    pane.appendChild(warningChip);
    document.body.appendChild(pane);
    expect(opacityOf(warningChip)).not.toBe('0.3');
    expect(opacityOf(warningChip)).not.toBe('0.5');
  });
});

describe('the lens never carries a level colour', () => {
  it('no rule of the lens\'s fade names a warning level hex or a level variable', () => {
    const rules = sliceRules('data-warn');
    expect(rules.length).toBeGreaterThan(0);
    const lens = rules.filter((r) => r.includes('data-warn-lens') || r.includes("[data-warn='out']"));
    expect(lens.length).toBeGreaterThan(0);
    for (const rule of lens) {
      expect(rule.toLowerCase()).not.toMatch(/#ca0a37|#ff9900|#ffe923|warning-level|level-(red|amber|yellow)/);
    }
  });
});
