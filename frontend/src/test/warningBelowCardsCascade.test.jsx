import {
  describe, it, expect, beforeAll, afterAll, afterEach,
} from 'vitest';
import { injectStyle, sliceRuleList } from './cssTestKit.js';

/**
 * The layout rules for warning lanes on the desktop strip, asserted against the REAL `index.css`
 * (yellow-warnings-below-cards-plan.md rule 10): a lane beside a warning keeps its own height, and every focusable thing
 * a warning brings is kept clear of the sticky date row. jsdom resolves the cascade but does no layout, so what is
 * pinned is the computed declaration.
 */

let style;
beforeAll(() => {
  const rules = sliceRuleList((selector) => /wf-lane-item|wf-wlane|wf-wcredit|wf-warnfoot/.test(selector)).join('\n');
  style = injectStyle(`:root { --safe-t: 0px; }\n${rules}`);
});
afterAll(() => style.remove());
afterEach(() => { document.body.innerHTML = ''; });

/** The desktop strip's lane list, holding {@code html}; returns the element matching {@code selector}. */
function inStrip(html, selector) {
  document.body.innerHTML = `<div class="wf-hstrip wf-hstrip-rows"><ul class="wf-lanes">${html}</ul></div>`;
  return document.querySelector(selector);
}

describe('a lane sharing a row with a warning', () => {
  it('keeps its own height, while any other lane stretches with its row', () => {
    const item = (attr) => inStrip(`<li class="wf-lane-item" ${attr}></li>`, 'li');
    expect(getComputedStyle(item('data-beside-warning="true"')).alignSelf).toBe('start');
    expect(getComputedStyle(item('')).alignSelf).not.toBe('start');
  });
});

describe('focus under the sticky date row', () => {
  it.each([
    ['the warning button', '<li class="wf-lane-item"><button class="wf-wlane"></button></li>', 'button'],
    ['the credit link', '<li class="wf-lane-item"><span class="wf-wcredit"><a href="#x">c</a></span></li>', 'a'],
    ['the stale line\'s link', '<li class="wf-lane-item wf-warnfoot"><a href="#x">c</a></li>', 'a'],
  ])('reserves room above %s', (name, html, selector) => {
    const margin = getComputedStyle(inStrip(html, selector)).scrollMarginTop;
    expect(margin).not.toBe('');
    expect(margin).not.toBe('0px');
  });
});
