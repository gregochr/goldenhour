import {
  describe, it, expect, beforeAll, afterAll, afterEach,
} from 'vitest';
import { sliceRuleList } from './cssTestKit.js';
import { hexToken, tokenValue } from './themeCss.js';

/**
 * What the warning lens's fade does to a chip, asserted against the REAL `index.css` (weather-warnings-plan.md section
 * 16.6, WW3; the technique and its limits are `mapTopicDimCascade.test.jsx`'s and `askMapCascade.test.jsx`'s).
 *
 * <p>The fade is a specificity question in four places: it must not override Ask's .25 fade, it must beat the topic dim
 * (.5), it must restore on hover, focus and the selected place, and it must never reach
 * anything that is not a map chip, a `WarningChip` above all. The fade is on the chip's PARTS (the ring, the swatch, the
 * tide glyph) and its text is set to a muted ink, because axe counts opacity in contrast: a chip at .3 would fail AA on
 * its own name. jsdom resolves specificity and source order; it does not match {@code :hover} or
 * {@code :focus-visible} or resolve custom properties, so those restores are pinned as exclusions in the selector text.
 */

let style;
beforeAll(() => {
  const rules = [
    ...sliceRuleList((selector) => /wf-maplab-chip|wf-maplab-pick|wf-plabel/.test(selector)), ...sliceRuleList('wf-bsc'),
    ...sliceRuleList('wf-fav-mark'), ...sliceRuleList('wf-topics'), ...sliceRuleList('wf-tch'), ...sliceRuleList('wf-topic-alone'),
  ].join('\n');
  expect(rules).toContain('data-warn-lens');
  style = document.createElement('style');
  // jsdom drops a `var()` colour from the computed style, so each colour token is written out as its value.
  style.textContent = rules.replace(/var\(--color-([a-z0-9-]+)\)/g, (all, name) => tokenValue(name));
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
  el.innerHTML = '<i class="wf-maplab-chip-m"></i><i class="wf-plabel-mark"></i><span class="wf-plan-tick"></span><span class="wf-fav-mark"></span><b class="wf-maplab-chip-n">N</b>'
    + '<svg class="wf-maplab-chip-tw"></svg><em class="wf-maplab-chip-r">3</em>'
    + '<svg class="wf-bsc-bolt"></svg><b class="wf-bsc-n">B</b><em class="wf-bsc-h">3 m</em>'
    + '<span class="wf-topic-badges"></span>';
  layer.appendChild(el);
  pane.appendChild(layer);
  document.body.appendChild(pane);
  return el;
}
const opacityOf = (el) => getComputedStyle(el).opacity;
const rgb = (name) => {
  const probe = document.createElement('i');
  probe.style.color = hexToken(name);
  return probe.style.color;
};
const part = (el, selector) => el.querySelector(selector);
const PARTS = ['.wf-maplab-chip-m', '.wf-plabel-mark', '.wf-plan-tick', '.wf-maplab-chip-tw', '.wf-fav-mark', '.wf-bsc-bolt', '.wf-topic-badges'];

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
    // A Standout is the one exception: its pale plate takes the full ink (the next test).
    const rules = sliceRuleList('data-warn').filter((r) => r.includes('wf-maplab-chip-n') && !r.includes('standout'));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).toContain('var(--color-ink-2)');
    expect(sliceRuleList('data-warn').some((r) => r.includes('box-shadow'))).toBe(true);
    expect(sliceRuleList('data-warn').some((r) => r.includes('border-color'))).toBe(true);
  });

  it('is not faded without the lens on the pane, or when it is inside', () => {
    for (const selector of PARTS) {
      expect(opacityOf(part(chip({ 'data-warn': 'out' }, { lens: false }), selector))).not.toBe('0.3');
      expect(opacityOf(part(chip({ 'data-warn': 'in' }), selector))).not.toBe('0.3');
      expect(opacityOf(part(chip({}), selector))).not.toBe('0.3');
    }
  });

  it('a coastal miss is at the same strength as any chip, inside or outside: the tide never fades it', () => {
    for (const warn of ['in', 'out']) {
      expect(opacityOf(chip({ 'data-tide': 'miss', 'data-warn': warn }))).toBe(opacityOf(chip({ 'data-warn': warn })));
    }
    expect(opacityOf(chip({ 'data-tide': 'miss' }, { lens: false }))).toBe(opacityOf(chip({}, { lens: false })));
  });

  it('⚠️ the topic dim touches no data-warn chip: not twice on an outside one, not at all on a covered one', () => {
    expect(opacityOf(chip({ 'data-warn': 'out' }, { topic: true }))).not.toBe('0.5');
    // While the lens is on, the topic dim touches no chip that carries data-warn: a covered chip keeps full strength.
    expect(opacityOf(chip({ 'data-warn': 'in' }, { topic: true }))).not.toBe('0.5');
    expect(opacityOf(chip({ 'data-warn': 'in', 'data-tide': 'miss' }, { topic: true }))).not.toBe('0.5');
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
    const fading = sliceRuleList('data-warn').filter((r) => r.includes('data-warn-lens'));
    expect(fading.length).toBeGreaterThan(0);
    for (const rule of fading) {
      expect(rule).toContain(':not(:hover)');
      expect(rule).toContain(':not(:focus-visible)');
      expect(rule).toContain(":not([data-selected='true'])");
      expect(rule).toContain(':not([data-ask])');
    }
  });

  it('big-seas chips fade by their own parts and rings', () => {
    const seas = chip({ 'data-warn': 'out' }, { className: 'wf-maplab-chip wf-bsc' });
    expect(opacityOf(part(seas, '.wf-bsc-bolt'))).toBe('0.3');
  });
});

describe('a faded Standout is a pale opaque plate', () => {
  const standout = (attrs) => chip(
    { 'data-mark': 'standout', ...attrs },
    { className: 'wf-maplab-chip wf-plabel' },
  );

  /** The pale plate, resolved by jsdom as the rule's own `color-mix()` is. */
  const PALE = () => {
    const probe = document.createElement('i');
    probe.style.color = `color-mix(in srgb, ${hexToken('rate-flip-fill')} 35%, ${hexToken('bg')})`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  };
  const plate = (el) => getComputedStyle(el).backgroundColor;
  const ink = (el, selector) => getComputedStyle(part(el, selector)).color;

  it.each([
    ['outside the warning', { 'data-warn': 'out' }, {}],
    ['outside, under a tide miss', { 'data-warn': 'out', 'data-tide': 'miss' }, {}],
  ])('%s: 35%% of the gold on the page, its name in the ink, not dimmed by opacity', (_, attrs, options) => {
    const el = chip({ 'data-mark': 'standout', ...attrs }, { className: 'wf-maplab-chip wf-plabel', ...options });

    expect(plate(el)).toBe(PALE());
    expect(ink(el, '.wf-maplab-chip-n')).toBe(rgb('ink'));
    expect(opacityOf(el)).not.toBe('0.5');
  });

  it('a tide miss alone leaves it solid', () => {
    const el = chip(
      { 'data-mark': 'standout', 'data-tide': 'miss' },
      { className: 'wf-maplab-chip wf-plabel', lens: false },
    );

    expect(plate(el)).toBe(rgb('rate-flip-fill'));
  });

  it('outside the warning with a tide match, the faded wave, bookmark and tick take the ink, not the page colour', () => {
    const el = standout({ 'data-warn': 'out', 'data-tide': 'match' });

    expect(getComputedStyle(el).color).toBe(rgb('ink'));
    expect(ink(el, '.wf-maplab-chip-tw')).toBe(rgb('ink-2'));
    for (const selector of ['.wf-fav-mark', '.wf-plan-tick']) {
      expect(ink(el, selector)).not.toBe(rgb('bg'));
    }
  });

  it('under a topic it keeps the topic\'s .5 on its solid plate', () => {
    const el = chip(
      { 'data-mark': 'standout', 'data-tide': 'miss' },
      { className: 'wf-maplab-chip wf-plabel', lens: false, topic: true },
    );

    expect(opacityOf(el)).toBe('0.5');
    expect(plate(el)).toBe(rgb('rate-flip-fill'));
  });

  it.each([
    ['Ask\'s fade', { 'data-ask': 'fade' }, '0.25'],
    ['selected', { 'data-selected': 'true' }, null],
  ])('%s returns it to the full gold', (_, attrs, opacity) => {
    const el = standout({ 'data-warn': 'out', 'data-tide': 'miss', ...attrs });

    expect(plate(el)).toBe(rgb('rate-flip-fill'));
    if (opacity) expect(opacityOf(el)).toBe(opacity);
  });

  it('a quieter word takes the muted ink', () => {
    const el = chip({ 'data-mark': 'maybe', 'data-warn': 'out' }, { className: 'wf-maplab-chip wf-plabel' });

    expect(getComputedStyle(part(el, '.wf-maplab-chip-n')).color).toBe(rgb('ink-2'));
  });
});

describe('a faded Maybe and Worth it keep their own look', () => {
  const faded = (mark, attrs = {}) => chip(
    { 'data-mark': mark, 'data-warn': 'out', ...attrs },
    { className: 'wf-maplab-chip wf-plabel' },
  );
  const mix = (value) => {
    const probe = document.createElement('i');
    probe.style.color = value;
    document.body.appendChild(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  };
  const half = (name) => mix(`color-mix(in srgb, ${hexToken(name)} 50%, transparent)`);
  const style = (el) => getComputedStyle(el);

  it('Maybe keeps half its edge', () => {
    expect(style(faded('maybe')).borderColor).toBe(half('rate-mark-maybe'));
  });

  it('Worth it keeps half its edge on a faint opaque tint', () => {
    const el = faded('worth-it');

    expect(style(el).borderColor).toBe(half('rate-mark-worth'));
    expect(style(el).backgroundColor).toBe(mix(`color-mix(in srgb, ${hexToken('rate-mark-worth')} 15%, ${hexToken('bg')})`));
  });

  it('Poor keeps neither', () => {
    expect(style(faded('poor')).borderColor).not.toBe(half('rate-mark-maybe'));
    expect(style(faded('poor')).borderColor).not.toBe(half('rate-mark-worth'));
  });

  it.each(['maybe', 'worth-it'])('%s is restored when selected', (mark) => {
    expect(style(faded(mark, { 'data-selected': 'true' })).borderColor).not.toBe(half(`rate-mark-${mark === 'maybe' ? 'maybe' : 'worth'}`));
  });
});

describe('the order of the three fades: Ask .25 < warning .3 < topic .5', () => {
  it('reads that way from the stylesheet', () => {
    const ask = Number(opacityOf(chip({ 'data-ask': 'fade' })));
    const warn = Number(opacityOf(part(chip({ 'data-warn': 'out' }), '.wf-maplab-chip-m')));
    const topic = Number(opacityOf(chip({}, { topic: true })));
    expect([ask, warn, topic]).toEqual([0.25, 0.3, 0.5]);
  });
});

describe('what the fade can never reach', () => {
  it('every rule that fades on data-warn is scoped under the label layer\'s chips, so a WarningChip never matches', () => {
    const rules = sliceRuleList('data-warn').filter((r) => r.includes('data-warn-lens'));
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
    const rules = sliceRuleList('data-warn');
    expect(rules.length).toBeGreaterThan(0);
    const lens = rules.filter((r) => r.includes('data-warn-lens') || r.includes("[data-warn='out']"));
    expect(lens.length).toBeGreaterThan(0);
    for (const rule of lens) {
      expect(rule.toLowerCase()).not.toMatch(/#ca0a37|#ff9900|#ffe923|warning-level|level-(red|amber|yellow)/);
    }
  });
});
