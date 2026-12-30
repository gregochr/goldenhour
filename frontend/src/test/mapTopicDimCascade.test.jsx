import {
  describe, it, expect, beforeAll, afterAll, afterEach,
} from 'vitest';
import { sliceRuleList } from './cssTestKit.js';
import { hexToken, tokenValue } from './themeCss.js';
import { readAppCss } from './appCss.js';

/**
 * What the topic dim does to a chip or a pin, asserted against the REAL `index.css`
 * (hot-topics-by-day-plan §3 M1 "Dim"; the technique and its limits are `askMapCascade.test.jsx`'s).
 *
 * <p>The dim is a specificity question in three places: it must NOT override Ask's .25 fade, it must
 * dim a coastal miss like any other chip, and it must not touch a big-seas chip, an Ask pick or the selected
 * place. jsdom resolves specificity and source order; it does not match {@code :hover} or
 * {@code :focus-visible} or lay anything out, so the hover/focus restores are pinned as exclusions in
 * the selector rather than by a hover jsdom cannot make.
 */


let style;
beforeAll(() => {
  const rules = [
    ...sliceRuleList((selector) => /wf-maplab-chip|wf-maplab-pick|wf-plabel/.test(selector)),
    ...sliceRuleList('wf-topics'), ...sliceRuleList('wf-tch'), ...sliceRuleList('wf-topic-alone'),
    ...sliceRuleList('wf-map-chrome-tl'), ...sliceRuleList('wf-win-control'), ...sliceRuleList('wf-big-seas'),
  ].join('\n');
  expect(rules).toContain('data-topic-selected');
  style = document.createElement('style');
  // jsdom drops a `var()` colour from the computed style, so each colour token is written out as its value.
  style.textContent = rules.replace(/var\(--color-([a-z0-9-]+)\)/g, (all, name) => tokenValue(name));
  document.head.appendChild(style);
});
afterAll(() => style.remove());
afterEach(() => { document.body.innerHTML = ''; });

/** A mark inside the label layer inside the pane, as the app renders it. */
function mark(tag, className, attrs = {}, { selectedTopic = true } = {}) {
  const pane = document.createElement('div');
  pane.className = 'wf-map-tab';
  if (selectedTopic) pane.setAttribute('data-topic-selected', 'true');
  const layer = document.createElement('div');
  layer.className = 'wf-maplab-layer';
  const el = document.createElement(tag);
  el.className = className;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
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

describe.each([['chip', 'wf-maplab-chip']])('an ordinary %s', (_, className) => {
  it('steps back to .5 while a topic is selected, and not otherwise', () => {
    expect(opacityOf(mark('button', className))).toBe('0.5');
    expect(opacityOf(mark('button', className, {}, { selectedTopic: false }))).not.toBe('0.5');
  });

  it('a tide MISS is not dimmed on its own, and dims to .5 like any other', () => {
    expect(opacityOf(mark('button', className, { 'data-tide': 'miss' }, { selectedTopic: false })))
      .toBe(opacityOf(mark('button', className, {}, { selectedTopic: false })));
    expect(opacityOf(mark('button', className, { 'data-tide': 'miss' }))).toBe('0.5');
  });

  it('⚠️ Ask\'s fade wins when both apply: .25, not .5', () => {
    expect(opacityOf(mark('button', className, { 'data-ask': 'fade' }))).toBe('0.25');
    expect(opacityOf(mark('button', className, { 'data-ask': 'fade', 'data-tide': 'miss' }))).toBe('0.25');
  });

  it('⚠️ never dims a place the selected topic rings (data-topic-mark); Ask\'s fade still wins on it', () => {
    expect(opacityOf(mark('button', className, { 'data-topic-mark': 'true' }))).not.toBe('0.5');
    expect(opacityOf(mark('button', className, { 'data-topic-mark': 'true', 'data-ask': 'fade' }))).toBe('0.25');
    // And an ordinary one beside it still reads .5.
    expect(opacityOf(mark('button', className))).toBe('0.5');
  });

  it('never dims an Ask pick', () => {
    expect(opacityOf(mark('button', className, { 'data-ask': 'pick' }))).not.toBe('0.5');
  });

  it('is not dimmed when it is the selected place', () => {
    expect(opacityOf(mark('button', className, { 'data-selected': 'true' }))).not.toBe('0.5');
  });

  it('names hover and keyboard focus as exclusions in the selector, so they restore it', () => {
    const dim = sliceRuleList('data-topic-selected').filter((r) => r.includes(className) && r.includes('opacity: 0.5'));
    expect(dim.length).toBeGreaterThan(0);
    for (const rule of dim) {
      expect(rule).toContain(':not(:hover)');
      expect(rule).toContain(':not(:focus-visible)');
    }
  });
});

describe('badges alone (a marked place with no chip)', () => {
  it('is never dimmed by the topic dim: it is not a .wf-maplab-chip, and it is the answer', () => {
    expect(opacityOf(mark('button', 'wf-topic-alone'))).not.toBe('0.5');
  });

  it('still fades to .25 while an answer\'s picks are on the map, restored on hover, focus and selection', () => {
    expect(opacityOf(mark('button', 'wf-topic-alone', { 'data-ask': 'fade' }))).toBe('0.25');
    expect(opacityOf(mark('button', 'wf-topic-alone', { 'data-ask': 'fade', 'data-selected': 'true' }))).toBe('1');
    const rules = sliceRuleList('wf-topic-alone').join('\n');
    expect(rules).toContain("[data-ask='fade']:hover");
    expect(rules).toContain("[data-ask='fade']:focus-visible");
  });
});

describe('a big-seas chip', () => {
  it('never dims: it is the marked answer on a big-seas day', () => {
    expect(opacityOf(mark('button', 'wf-maplab-chip wf-bsc'))).not.toBe('0.5');
  });
});

describe('the chips row', () => {
  it('is pointer-events: none, with the chips auto (a wrapped row must not swallow map drags)', () => {
    const row = document.createElement('div');
    row.className = 'wf-topics';
    const chip = document.createElement('button');
    chip.className = 'wf-tch';
    row.appendChild(chip);
    document.body.appendChild(row);
    expect(getComputedStyle(row).pointerEvents).toBe('none');
    expect(getComputedStyle(chip).pointerEvents).toBe('auto');
  });

  it('the phone column is a 36px round icon button, and nothing hides a "where" text any more', () => {
    const css = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
    const column = sliceRuleList('.wf-topics--column .wf-tch').filter((r) => r.startsWith('.wf-topics--column .wf-tch '));
    expect(column.join('\n')).toMatch(/width:\s*36px/);
    expect(column.join('\n')).toMatch(/border-radius:\s*50%/);
    expect(css).not.toMatch(/\.wf-tch-w/);
  });

  it('keeps a real outline on the selected chip in forced colours', () => {
    const css = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/@media \(forced-colors: active\) \{\s*\.wf-tch\[aria-pressed='true'\] \{ outline: 2px solid Highlight; \}/);
  });
});

describe('hit-testing in the top-left chrome group', () => {
  /** The group as the app renders it: the control (with a dropdown inside), the big-seas line, the chips. */
  function group() {
    const pane = document.createElement('div');
    pane.className = 'wf-map-tab';
    pane.innerHTML = `
      <div class="wf-map-chrome-tl" id="g">
        <div class="wf-win-control" id="control"><button id="pill"></button><div id="menu"></div></div>
        <div class="wf-big-seas" id="seas"><button id="go"></button></div>
        <div class="wf-topics" id="row"><button class="wf-tch" id="chip"></button><p class="wf-topics-sky" id="sky"></p></div>
      </div>`;
    document.body.appendChild(pane);
    return (id) => getComputedStyle(document.getElementById(id)).pointerEvents;
  }

  it('⚠️ the GROUP lets presses through to the map: its gaps and empty space are not hit-testable', () => {
    expect(group()('g')).toBe('none');
  });

  it('the controls opt back in: the window control (and what it contains, the big-seas line in the pull-down too) and the chips', () => {
    const pe = group();
    expect(pe('control')).toBe('auto');
    expect(pe('pill')).toBe('auto');
    expect(pe('menu')).toBe('auto');
    expect(pe('chip')).toBe('auto');
  });

  it('the chips row itself, and the sky-wide line in it, stay transparent to presses', () => {
    const pe = group();
    expect(pe('row')).toBe('none');
    expect(pe('sky')).toBe('none');
  });
});

describe('a quiet name under the dim (golden-labels-plan.md)', () => {
  it.each(['poor', 'unrated', 'outside'])('%s takes the stronger name colour, so it reads no worse', (kind) => {
    const dimmed = mark('button', 'wf-maplab-chip wf-plabel', { 'data-mark': kind });
    const plain = mark('button', 'wf-maplab-chip wf-plabel', { 'data-mark': kind }, { selectedTopic: false });

    expect(getComputedStyle(dimmed).color).toBe(rgb('rate-name-maybe'));
    expect(getComputedStyle(plain).color).toBe(rgb('rate-name-poor'));
  });
});

describe('a Worth it under the dim', () => {
  const worth = (attrs, options) => mark('button', 'wf-maplab-chip wf-plabel', { 'data-mark': 'worth-it', ...attrs }, options);
  const plate = (el) => getComputedStyle(el).backgroundColor;

  it('takes the page colour as its plate, so its name is no less readable for the dim', () => {
    expect(plate(worth())).toBe(rgb('bg'));
    expect(plate(worth({}, { selectedTopic: false }))).toBe(rgb('rate-tint-worth'));
  });

  it.each([
    ['selected', { 'data-selected': 'true' }],
    ['marked by the topic', { 'data-topic-mark': 'true' }],
  ])('keeps its tint when %s', (_, attrs) => {
    expect(plate(worth(attrs))).toBe(rgb('rate-tint-worth'));
  });
});
