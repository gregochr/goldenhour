import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The tide lock's stylesheet rules, read as text (jsdom applies no stylesheet, so a component test
 * cannot see them). Comments are stripped so prose naming a selector can never satisfy a check.
 */
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first rule whose selector list has `selector` as one entry, or null. */
function ruleBody(selector) {
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  let m = rule.exec(css);
  while (m !== null) {
    if (m[1].split(',').some((entry) => entry.trim() === selector)) return m[2];
    m = rule.exec(css);
  }
  return null;
}

describe('tide lock CSS pins', () => {
  it('a disabled segment button carries no opacity of its own, so .wf-lens-locked cannot double-dim', () => {
    const body = ruleBody('.wf-seg-btn:disabled');
    expect(body).not.toBeNull();
    expect(body).not.toMatch(/opacity/);
  });
});

describe('tide upsell CSS pins (F2)', () => {
  it('the zero-height anchor cancels its flex gap so opening does not shift the stack', () => {
    const body = ruleBody('.wf-tide-upsell-anchor');
    expect(body).toMatch(/height:\s*0/);
    expect(body).toMatch(/margin-bottom:\s*-6px/);
  });
});
