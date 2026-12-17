import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The first-paint literals behind `--wf-lens-reserve` / `--wf-bar-h` (WCAG 2.4.11: `scroll-margin-top` reads them until
 * `useLensReserve` has measured). jsdom has no layout, so the values are the browser measurements Fell F5d recorded
 * (index.css carries the figures), pinned here as text: a change to the lens that moves a row means re-measuring, and this
 * file is where that is noticed.
 */
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

describe('the lens reservation literals', () => {
  it('leaves the desktop and tablet reserve at 98px (measured 105px at rest and 148px at 640px, unchanged by F5d: a desktop change of its own)', () => {
    expect(css.match(/^ {2}--wf-lens-reserve: \d+px;/gm)).toEqual(['  --wf-lens-reserve: 98px;']);
  });

  it('declares the phone reserve and lens height inside the phone query, from the one-row lens (131px and 96px)', () => {
    const at = css.indexOf('    --wf-lens-reserve: 131px;');
    expect(at).toBeGreaterThan(-1);
    expect(css.slice(css.lastIndexOf('@media', at), at)).toContain('(max-width: 639px)');
    expect(css.slice(at, at + 80)).toContain('--wf-bar-h: 96px;');
  });
});
