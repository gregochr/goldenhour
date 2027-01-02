import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { declared } from './cssRuleKit.js';
import { injectRealTokens, sliceRuleList, tokenColor } from './cssTestKit.js';

/** The week's best card's ring (`index.css`): amber where Worth it, grey otherwise, against the real rules and tokens. */
const ringRules = () => sliceRuleList((s) => s === '.wf-hc' || /wf-hc-(best(week|quiet)|lg)/.test(s));

let tokens;
let sheet;
beforeAll(() => {
  tokens = injectRealTokens();
  sheet = document.createElement('style');
  sheet.textContent = ringRules().join('\n');
  document.head.appendChild(sheet);
});
afterAll(() => {
  tokens.remove();
  sheet.remove();
});
afterEach(() => { document.body.innerHTML = ''; });

const styleOf = (className) => {
  const el = document.createElement('div');
  el.className = className;
  document.body.appendChild(el);
  return window.getComputedStyle(el);
};

describe('the week\'s best ring', () => {
  it('is grey, 1px border plus 1px inset, with no glow, on a card that is not Worth it', () => {
    const style = styleOf('wf-hc wf-hc-bestquiet');
    const grey = tokenColor('--color-edge');
    expect(grey).not.toBe(tokenColor('--color-ring-best'));
    expect(style.borderTopColor).toBe(grey);
    expect(style.borderTopWidth).toBe('1px');
    expect(style.boxShadow).toContain(`${grey} 0px 0px 0px 1px inset`);
    expect(style.boxShadow).not.toContain('22px');
  });

  it('stays amber, with its glow, on a Worth it card', () => {
    const style = styleOf('wf-hc wf-hc-bestweek');
    expect(style.borderTopColor).toBe(tokenColor('--color-ring-best'));
    expect(style.boxShadow).not.toContain('rgba(0, 0, 0, 0)');
  });

  it('leaves the grey card\'s notch unfilled above the border line', () => {
    expect(declared('.wf-hc-bestquiet > .wf-hc-lg', 'background'))
      .toBe('linear-gradient(transparent 7px, var(--color-surface) 0)');
  });

  it('is on no other card', () => {
    const style = styleOf('wf-hc');
    expect(style.borderTopColor).not.toBe(tokenColor('--color-edge'));
    expect(style.boxShadow).not.toContain('inset');
  });

  it('survives a pointer: both rings out-rank the control card\'s hover', () => {
    // Amber names its hover arm; grey is three classes, above `div.wf-hc:where([data-control]):hover` (0,2,1).
    const rules = ringRules().join('\n');
    expect(rules).toContain('div.wf-hc.wf-hc.wf-hc-bestweek:hover');
    expect(rules).toContain('.wf-hc.wf-hc.wf-hc-bestquiet {');
  });
});

/** The pick's words (owner, 2027-01-02): plain text in the top row; only "Best this week" is a notch on the edge. */
describe('the pick\'s words', () => {
  const wordsOf = (cardClass, attrs) => {
    document.body.innerHTML = `<div class="${cardClass}"><span class="wf-hc-lg" ${attrs}></span></div>`;
    return window.getComputedStyle(document.querySelector('.wf-hc-lg'));
  };

  it.each([
    ['Best bet', 'data-pick="best"', '--color-verdict-5', '700'],
    ['Also good', 'data-pick="also"', '--color-verdict-5', '600'],
    ['Early promise', 'data-early="true"', '--color-ink-2', '600'],
  ])('%s is in flow, with no fill, in its own ink', (_name, attrs, ink, weight) => {
    const style = wordsOf('wf-hc', attrs);
    expect(style.position).not.toBe('absolute');
    expect(['', 'rgba(0, 0, 0, 0)', 'transparent']).toContain(style.backgroundColor);
    expect(style.color).toBe(tokenColor(ink));
    expect(style.fontWeight).toBe(weight);
  });

  it.each([
    ['wf-hc wf-hc-bestweek', 'true', '--color-accent'],
    ['wf-hc wf-hc-bestquiet', 'quiet', '--color-ink-2'],
  ])('"Best this week" stays a notch on %s', (cardClass, mark, ink) => {
    const style = wordsOf(cardClass, `data-pick="best" data-best-week="${mark}"`);
    expect(style.position).toBe('absolute');
    expect(style.top).toBe('-8px');
    expect(style.color).toBe(tokenColor(ink));
    expect(style.fontWeight).toBe('700');
  });
});
