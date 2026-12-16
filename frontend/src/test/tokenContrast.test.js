import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contrast } from './colourContrast.js';

/**
 * The Fell dark palette, measured (docs/engineering/fell-restyle-plan.md, F2b). Reads `index.css` and `index.html`, so a
 * retuned token that loses contrast, or a deleted token that comes back, fails here rather than in a screenshot.
 */
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

/** A token's #rrggbb value, read from its declaration. */
const token = (name) => {
  const m = new RegExp(`--color-${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`).exec(css);
  if (!m) throw new Error(`--color-${name} is not declared as a hex literal in index.css`);
  return m[1].toUpperCase();
};

const SURFACES = ['bg', 'surface', 'chip'];

describe('the Fell dark surfaces', () => {
  it.each([['bg', '#0E141B'], ['surface', '#172029'], ['chip', '#1F2A36']])('--color-%s is %s', (name, hex) => {
    expect(token(name)).toBe(hex);
  });
});

describe('text colours clear 4.5:1 on bg, surface and chip', () => {
  it.each(['ink', 'ink-2', 'ink-3', 'danger', 'danger-2', 'ok', 'accent', 'focus', 'sun', 'rare', 'yours', 'tide', 'topic-eclipse', 'topic-dust'])(
    '%s', (name) => {
      for (const surface of SURFACES) {
        expect(contrast(token(name), token(surface)), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('ink-3 on chip is the tightest quiet-text pair, and clears 4.5:1', () => {
    expect(contrast(token('ink-3'), token('chip'))).toBeGreaterThanOrEqual(4.5);
  });

  it('on-ink reads on the pressed segment fill, and go-ink on the go fill', () => {
    expect(contrast(token('on-ink'), token('on'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('go-ink'), token('go'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('boundaries', () => {
  it('edge clears 3:1 (SC 1.4.11) on bg, surface and chip', () => {
    for (const surface of SURFACES) {
      expect(contrast(token('edge'), token(surface)), `edge on ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('ink-4 is decorative only: it is named as such and is below the text floor on chip', () => {
    expect(contrast(token('ink-4'), token('chip'))).toBeLessThan(3);
  });

  it('line is a hairline, deliberately quiet, and card-line is transparent in dark', () => {
    expect(contrast(token('line'), token('surface'))).toBeLessThan(3);
    expect(css).toMatch(/--color-card-line:\s*transparent\s*;/);
  });

  it('an unlit star reads as a graphic on the surface (3:1)', () => {
    expect(contrast(token('star-off'), token('surface'))).toBeGreaterThanOrEqual(3);
  });
});

describe('the retired tokens stay retired', () => {
  const declared = (name) => new RegExp(`--color-${name}\\s*:`).test(css);

  it.each(['panel', 'line-2', 'coral', 'coral-2', 'segment-active', 'runbar-1', 'runbar-5', 'badge-coral'])(
    '--color-%s is not declared', (name) => {
      expect(declared(name)).toBe(false);
    },
  );

  it('--color-ink-3 is declared once: both scoped overrides are gone', () => {
    expect(css.match(/--color-ink-3\s*:/g)).toHaveLength(1);
  });

  it('nothing references a retired token', () => {
    expect(css).not.toMatch(/var\(--color-(?:panel|line-2|coral|coral-2|segment-active|runbar-\d)\)/);
  });
});

describe('theme-color', () => {
  it('is the dark page background', () => {
    expect(html).toMatch(/<meta name="theme-color" content="#0E141B"/i);
    expect(token('bg')).toBe('#0E141B');
  });
});
