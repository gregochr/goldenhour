import { describe, it, expect } from 'vitest';
import { RULES, bodies, declared } from './cssRuleKit.js';

/**
 * The week's best on a narrow line: the rating, which the ellipsis had already cut from sight, becomes a 1px box at the
 * start of the line, so no box of it lies past the screen edge after a long place name (E2E smoke, edge-states.spec.js,
 * "never overflow sideways" at 320). Asserted as text: jsdom has no layout and evaluates no container query.
 */
const PHONE = '(max-width: 639px)';
const NARROW = '@container wf-sec-best (max-width: 179px)';
const RATING = '.wf-sec-best-t > [data-rating]';
const SEPARATOR = '.wf-sec-best-t > .wf-sec-best-sep';

describe('the week\'s best rating on a narrow line', () => {
  it('makes the button the measured container on a phone only, where its width does not come from its words', () => {
    expect(declared('.wf-sec-best', 'container', PHONE)).toBe('wf-sec-best / inline-size');
    expect(declared('.wf-sec-best', 'flex', PHONE)).toBe('1 1 0');
    const elsewhere = RULES.filter((r) => r.selector === '.wf-sec-best' && !r.media.some((m) => m.includes(PHONE)));
    expect(elsewhere.map((r) => r.body).join(' ')).not.toContain('container');
  });

  it('hides the rating from sight as a 1px box at the start of the line, never from a screen reader', () => {
    expect(declared(RATING, 'position', NARROW)).toBe('absolute');
    expect(declared(RATING, 'left', NARROW)).toBe('0');
    expect(declared(RATING, 'top', NARROW)).toBe('0');
    expect(declared(RATING, 'width', NARROW)).toBe('1px');
    expect(declared(RATING, 'height', NARROW)).toBe('1px');
    expect(declared(RATING, 'overflow', NARROW)).toBe('hidden');
    expect(declared(RATING, 'clip-path', NARROW)).toBe('inset(50%)');
    const all = bodies(RATING, NARROW).join(' ');
    expect(all).not.toContain('display');
    expect(all).not.toContain('visibility');
  });

  it('gives the rating\'s comma no room with it', () => {
    expect(declared(SEPARATOR, 'font-size', NARROW)).toBe('0');
  });

  it('keeps both rules inside the phone query, so desktop and tablet are unchanged', () => {
    [RATING, SEPARATOR].forEach((selector) => {
      const rules = RULES.filter((r) => r.selector === selector);
      expect(rules).toHaveLength(1);
      expect(rules[0].media.some((m) => m.includes(PHONE))).toBe(true);
    });
  });
});
