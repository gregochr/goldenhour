import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * U3's stylesheet pins (docs/engineering/ui-controls-plan.md), read as text because jsdom applies no stylesheet.
 * Comments are stripped so prose naming a selector can never satisfy a check.
 */
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule body whose selector list has `selector` as an entry (media-scoped rules included). */
function bodies(selector) {
  const out = [];
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  let m = rule.exec(css);
  while (m !== null) {
    if (m[1].split(',').some((entry) => entry.trim() === selector)) out.push(m[2]);
    m = rule.exec(css);
  }
  return out;
}

describe('U3 stylesheet pins', () => {
  it('the filters rating steps share the row and take 6px, so all five fit the panel', () => {
    const [body] = bodies('.wf-filters-row > .wf-seg > .wf-seg-btn');
    expect(body).toMatch(/flex:\s*1 1 auto/);
    expect(body).toMatch(/min-width:\s*0/);
    expect(body).toMatch(/padding:\s*0 6px/);
  });

  it('the compact guide door is defined once, with a phone 44px target', () => {
    expect(bodies('.wf-guide-link--compact')).toHaveLength(1);
    const inset = bodies('.wf-guide-link--compact::after');
    expect(inset.map((b) => b.trim())).toEqual(['inset: -4px;', 'inset: -14px;']);
  });

  it('the warnings box keeps the 24px compact target, scoped to its own class', () => {
    expect(bodies('.wf-warning-guide.wf-guide-link--compact::after')[0]).toMatch(/inset:\s*-4px/);
  });

  it('the quiet-day chevron keeps its 14px: no padding on the svg, the gap is margin on the note', () => {
    expect(bodies('.wf-quiet-caret')[0]).not.toMatch(/padding/);
    expect(bodies('.wf-quiet-note:last-of-type')[0]).toMatch(/margin-right/);
  });

  it('the Coming up title reserves room for a chevron-only toggle, not the old "Open" word', () => {
    expect(bodies('.wf-cu-ent:has(> .wf-cu-toggle) .wf-cu-ttl')[0]).toMatch(/padding-right:\s*48px/);
  });

  it('the Best bet pill centres its mark on the text', () => {
    expect(bodies('.wf-bestbet-pill').some((b) => /align-items:\s*center/.test(b))).toBe(true);
  });
});
