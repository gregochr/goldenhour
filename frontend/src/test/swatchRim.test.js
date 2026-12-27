import { describe, it, expect } from 'vitest';
import { readCssNoComments } from './cssTestKit.js';

/** Fell F3a review: low-star ramp swatches keep a rim of `--color-mark-rim` so 1★ and 2★ do not vanish. */
describe('ramp swatches carry a rim', () => {
  const css = readCssNoComments();
  const ruleFor = (selector) => {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m = re.exec(css);
    while (m) {
      const selectors = m[1].split(',').map((x) => x.trim());
      if (selectors.includes(selector) && /box-shadow:[^;]*var\(--color-mark-rim\)/.test(m[2])) return m[2];
      m = re.exec(css);
    }
    return null;
  };

  it.each([
    '.wf-filters-dot',
    '.wf-jump-score i',
    '.wf-win-row-score i',
    '.wf-win-panel-swatch',
  ])('%s has an inset 1px --color-mark-rim ring', (selector) => {
    expect(ruleFor(selector)).toMatch(/inset 0 0 0 1px var\(--color-mark-rim\)/);
  });

  it('the filled chip square has an outer 1px rim, and never on the unrated ring or the gated dot', () => {
    const selector = ".wf-maplab-chip-m:not([data-unrated='true']):not([data-gated='true'])";
    expect(ruleFor(selector)).toMatch(/0 0 0 1px var\(--color-mark-rim\)/);
  });
});
