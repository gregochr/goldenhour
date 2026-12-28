import { describe, it, expect } from 'vitest';
import { readAppCss } from './appCss.js';

/**
 * The stylesheet half of the U2 close migration (docs/engineering/ui-controls-plan.md section 5), read from the real
 * `index.css` because jsdom measures no layout.
 */
const CSS = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first rule whose selector is exactly `selector`, inside `scope` (the whole sheet by default). */
function body(selector, scope = CSS) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`).exec(scope);
  return m ? m[1] : null;
}

describe('the map card head on a phone', () => {
  const phone = /@media \(max-width: 639px\), \(orientation: portrait\) and \(max-width: 759px\)\s*\{\s*\.wf-callout-head\s*\{([^}]*)\}/.exec(CSS);

  it('keeps the bookmark at least as far from the \u2715 as the corner target grows left', () => {
    expect(phone).not.toBeNull();
    const gap = Number(/gap:\s*(\d+)px/.exec(phone[1])[1]);
    const phoneBlock = /@media \(max-width: 639px\), \(orientation: portrait\) and \(max-width: 759px\)\s*\{[^@]*?\.wf-close--corner::after\s*\{\s*inset:\s*0 0 -(\d+)px -(\d+)px/.exec(CSS);
    expect(phoneBlock).not.toBeNull();
    expect(gap).toBeGreaterThanOrEqual(Number(phoneBlock[2]));
  });
});

describe('the docked place panel', () => {
  it('sizes its \u2715 target to --side-ctl-h, as the bookmark beside it', () => {
    expect(body('.wf-place-panel .wf-close::after')).toContain('inset: calc((28px - var(--side-ctl-h)) / 2)');
  });
});

describe('the drilldown back arrow', () => {
  it('matches the close: 28px square, 8px radius', () => {
    const rule = body('.wf-reg-back');
    expect(rule).toMatch(/width:\s*28px/);
    expect(rule).toMatch(/height:\s*28px/);
    expect(rule).toMatch(/border-radius:\s*var\(--r-ctl\)/);
  });
});
