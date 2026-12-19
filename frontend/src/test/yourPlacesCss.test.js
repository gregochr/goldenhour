import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Your places as one line of text above This week (docs/engineering/your-places-line-plan.md), asserted as text because
 * jsdom has no layout and the stylesheet is not loaded.
 */
const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const css = read('../index.css');

/** The declarations of the first rule whose selector is exactly this one. */
const ruleOf = (selector) => {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `${selector} exists`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf('}', at));
};

/** The body of the phone media query that holds this selector. */
const phoneRule = (selector) => {
  const at = css.indexOf(`  ${selector} {`);
  expect(at, `${selector} exists`).toBeGreaterThan(-1);
  const open = css.lastIndexOf('@media', at);
  expect(css.slice(open, at)).toContain('(max-width: 639px)');
  return css.slice(at, css.indexOf('}', at));
};

/**
 * Every rule of this stylesheet text whose selector mentions Your places. The selector is the text before the LAST `{`
 * of each chunk, so the first rule inside an `@media` block is read by its own selector, not as "@media (...)".
 */
const yourPlacesRules = (text) => text
  .split('}')
  .filter((chunk) => /(^|[\s,>])(section)?\.wf-yp(-row|-item|-chip|-name|-detail)?\b/.test(chunk.slice(0, chunk.lastIndexOf('{'))))
  .join('}');
const yourPlacesCss = () => yourPlacesRules(css);

describe('the Your places rule finder', () => {
  it('reads the first rule inside an @media block (where the phone rules lived)', () => {
    const phone = '@media (max-width: 639px) { .wf-yp-row { scroll-snap-type: x mandatory; } }';
    expect(yourPlacesRules(phone)).toContain('scroll-snap-type');
    expect(yourPlacesRules('.other { color: red; }')).toBe('');
  });
});

describe('Your places line layout', () => {
  it('is a two-column grid, label then list, aligned on the baseline', () => {
    const body = ruleOf('section.wf-yp');
    expect(body).toContain('display: grid');
    expect(body).toContain('grid-template-columns: auto minmax(0, 1fr)');
    expect(body).toContain('column-gap: 16px');
    expect(body).toContain('align-items: baseline');
    expect(body).toContain('border-bottom: 1px solid var(--color-line)');
  });

  it('wraps its list, so a wrapped line hangs under the first place', () => {
    const body = ruleOf('.wf-yp-row');
    expect(body).toContain('display: flex');
    expect(body).toContain('flex-wrap: wrap');
    expect(body).toContain('column-gap: 26px');
  });

  it('is one column on a phone, the label above the list', () => {
    expect(phoneRule('section.wf-yp')).toContain('grid-template-columns: minmax(0, 1fr)');
  });

  it('makes each place a text button at least 28px tall, with no box and no negative margin', () => {
    const body = ruleOf('.wf-yp-chip');
    expect(body).toContain('min-height: 28px');
    expect(body).toContain('border: 0');
    expect(body).toContain('background: none');
    expect(body).not.toContain('max-width: 300px');
    expect(body).not.toMatch(/margin:\s*-/);
  });

  it('keeps one weight and ink for every name, and the quiet status in ink-3', () => {
    expect(css).toContain('.wf-yp-chip .wf-yp-name { font-weight: 600; color: var(--color-ink); }');
    expect(css).toContain('.wf-yp-chip.wf-yp-quiet .wf-yp-detail { color: var(--color-ink-3); }');
    expect(css).not.toContain('.wf-yp-chip.wf-yp-quiet .wf-yp-name');
  });

  it('leaves no scroller, scroll-snap, end fade or hidden heading for Your places', () => {
    const mine = yourPlacesCss();
    expect(mine.length).toBeGreaterThan(0);
    for (const gone of ['overflow-x', 'scroll-snap', 'data-fade', 'clip: rect', 'mask-image']) {
      expect(mine, gone).not.toContain(gone);
    }
  });

  it('has no coarse-pointer block for the places (the 28px target holds at every width)', () => {
    expect(yourPlacesCss()).not.toContain('pointer: coarse');
  });
});
