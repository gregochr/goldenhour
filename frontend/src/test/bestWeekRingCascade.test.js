import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { declared } from './cssRuleKit.js';
import { injectRealTokens, sliceRuleList, tokenColor } from './cssTestKit.js';

/** The week's best card's ring (`index.css`): amber where Worth it, grey otherwise, against the real rules and tokens. */
const ringRules = () => sliceRuleList((s) => s === '.wf-hc' || /wf-hc-best(week|quiet)/.test(s));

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
    expect(rules).toContain('div.wf-hc.wf-hc-bestweek.wf-hc-bestweek:hover');
    expect(rules).toContain('.wf-hc.wf-hc.wf-hc-bestquiet {');
  });
});
