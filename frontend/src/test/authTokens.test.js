import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contrast } from './colourContrast.js';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of a top-level block, from its opening line to its matching brace. */
function blockBody(opener) {
  const start = css.indexOf(opener);
  expect(start, `${opener} must still be findable in index.css`).toBeGreaterThan(-1);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`${opener} is never closed`);
}

const SURFACE = '#172029';
const PAGE = '#0E141B';

describe('auth status tokens', () => {
  const staticBlock = blockBody('@theme static');

  it('--color-danger is declared inside the `@theme static` block, with its exact value', () => {
    // Outside it, Tailwind 4 prunes a theme variable no scanned file names, and the first thing
    // to name it would be a class the scanner cannot see (.field-error is an @apply).
    expect(staticBlock).toMatch(/--color-danger:\s*#FF7B72;/i);
  });

  it('--color-ok is declared inside the `@theme static` block, with its exact value', () => {
    expect(staticBlock).toMatch(/--color-ok:\s*#6FCF97;/i);
  });

  it('neither token is also declared in the plain @theme block (one home, so one place to prune)', () => {
    const plain = blockBody('@theme {');
    expect(plain).not.toMatch(/--color-danger/);
    expect(plain).not.toMatch(/--color-ok/);
  });

  it('--color-ok is a separate declaration from --color-verdict-go, and no longer shares its value', () => {
    // Verdict colours mean a forecast verdict; a met password rule is not one. The two must stay
    // independently retunable, so ok must not be written as var(--color-verdict-go).
    expect(staticBlock).not.toMatch(/--color-ok:\s*var\(/);
    expect(css).toMatch(/--color-verdict-go:\s*#8AAE72;/i);
  });

  it('clears 4.5:1 for 12px text on the card and the page background (figures from the plan)', () => {
    const errorOnSurface = contrast('#FF7B72', SURFACE);
    const errorOnPage = contrast('#FF7B72', PAGE);
    const okOnSurface = contrast('#6FCF97', SURFACE);

    expect(errorOnSurface).toBeGreaterThanOrEqual(4.5);
    expect(errorOnPage).toBeGreaterThanOrEqual(4.5);
    expect(okOnSurface).toBeGreaterThanOrEqual(4.5);
    // The Fell plan recorded 6.53, 7.34 and 8.66; a retuned token that quietly loses margin shows here.
    expect(errorOnSurface).toBeCloseTo(6.53, 1);
    expect(errorOnPage).toBeCloseTo(7.34, 1);
    expect(okOnSurface).toBeCloseTo(8.66, 1);
  });

  it('the contrast function itself is right: black on white is 21:1, a colour on itself is 1:1', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#FF7B72', '#FF7B72')).toBeCloseTo(1, 5);
  });

  it('the surfaces measured against are the live theme values', () => {
    expect(css).toMatch(/--color-surface:\s*#172029;/i);
    expect(css).toMatch(/--color-bg:\s*#0E141B;/i);
  });
});
