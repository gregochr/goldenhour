import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contrast } from './colourContrast.js';
import { sourceFiles } from './srcFiles.js';
import { regexEscape } from './regexEscape.js';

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
  it.each(['ink', 'ink-2', 'ink-3', 'danger', 'danger-2', 'caution', 'verdict-5', 'verdict-4', 'verdict-3', 'ok', 'accent', 'focus', 'sun', 'rare', 'yours', 'tide', 'topic-eclipse', 'topic-dust'])(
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

const RETIRED = [
  'panel', 'line-2', 'coral', 'coral-2', 'segment-active', 'runbar-1', 'runbar-2', 'runbar-3', 'runbar-4', 'runbar-5',
  'badge-coral', 'nlc', 'badge-also', 'eclipse', 'outside-veil',
  // Fell F3b: the verdict scale and the badge trio. EXACT names: `verdict-5/4/3` and `badge-rare/-tide/-nlc/-snow/-eclipse` stay.
  'verdict-go', 'verdict-marginal', 'verdict-standdown', 'badge-go', 'badge-go-hover', 'badge-maybe', 'badge-poor',
];
const UTILITY_PREFIXES = 'bg|text|border|ring|fill|stroke|outline|from|to|via|decoration|divide|shadow|accent|caret|placeholder';
/** A retired name as a `var(--color-NAME)` or a Tailwind colour utility (variants and /opacity allowed). */
const referenceOf = (name) => new RegExp(
  `var\\(--color-${regexEscape(name)}[,)]|(?:^|[\\s"'\`:!(])(?:${UTILITY_PREFIXES})-${regexEscape(name)}(?![\\w-])`,
);

/** Every `file:line` in the CSS and the JS/JSX sources that names a retired token. */
const referencesTo = (name) => {
  const re = referenceOf(name);
  const hits = [];
  const sources = [{ file: 'index.css', text: readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8') }]
    .concat(sourceFiles(['.js', '.jsx', '.css']).filter((f) => f.file !== 'index.css'));
  for (const { file, text } of sources) {
    text.split('\n').forEach((line, i) => {
      if (re.test(line) && !/^\s*(\/\*|\*|\/\/)/.test(line)) hits.push(`${file}:${i + 1}`);
    });
  }
  return hits;
};

describe('the retired tokens stay retired', () => {
  const declared = (name) => new RegExp(`--color-${regexEscape(name)}\\s*:`).test(css);

  it.each(RETIRED)('--color-%s is not declared', (name) => {
    expect(declared(name)).toBe(false);
  });

  it.each(RETIRED)('nothing in the CSS or JS/JSX names %s as a var() or a colour utility', (name) => {
    expect(referencesTo(name)).toEqual([]);
  });

  it('the matcher catches a utility and a var, and leaves the live eclipse and nlc tokens alone', () => {
    expect(referenceOf('coral').test('<a className="hover:bg-coral/20 x">')).toBe(true);
    expect(referenceOf('panel').test('x { color: var(--color-panel); }')).toBe(true);
    expect(referenceOf('eclipse').test('text-eclipse')).toBe(true);
    for (const live of ['text-topic-eclipse', 'bg-badge-eclipse', 'border-badge-nlc', 'var(--color-topic-eclipse)']) {
      expect(referenceOf('eclipse').test(live)).toBe(false);
      expect(referenceOf('nlc').test(live)).toBe(false);
    }
  });

  it('--color-ink-3 is declared once: both scoped overrides are gone', () => {
    expect(css.match(/--color-ink-3\s*:/g)).toHaveLength(1);
  });
});

describe('a focus ring on a pressed (light) control reads on the fill', () => {
  it('focus on the pressed fill is not enough, on-ink is', () => {
    expect(contrast(token('focus'), token('on'))).toBeLessThan(3);
    expect(contrast(token('on-ink'), token('on'))).toBeGreaterThanOrEqual(3);
  });

  it('a pressed segment, the segmented control and a pressed chip take the on-ink ring', () => {
    expect(css).toMatch(/\.wf-seg-btn\.on:focus-visible\s*\{\s*outline-color:\s*var\(--color-on-ink\)/);
    const seg = readFileSync(resolve(process.cwd(), 'src/components/data/Segmented.jsx'), 'utf8');
    expect(seg).toMatch(/bg-on text-on-ink focus-visible:outline-on-ink/);
    const chips = readFileSync(resolve(process.cwd(), 'src/components/data/Chips.jsx'), 'utf8');
    expect(chips).toMatch(/CHIP_ON = '[^']*focus-visible:outline-on-ink/);
  });
});

describe('a pressed chip is a solid `on` fill', () => {
  const rule = (selector) => new RegExp(`${regexEscape(selector)}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

  it.each(['.wf-cu-chip[aria-pressed="true"]', '.wf-filters-chip.active', '.wf-filters-chip-btn.on'])('%s', (sel) => {
    const body = rule(sel);
    expect(body).toMatch(/background:\s*var\(--color-on\)/);
    expect(body).toMatch(/color:\s*var\(--color-on-ink\)/);
    expect(body).toMatch(/border-color:\s*var\(--color-on\)/);
  });
});

describe('theme-color', () => {
  it('is the dark page background', () => {
    expect(html).toMatch(/<meta name="theme-color" content="#0E141B"/i);
    expect(token('bg')).toBe('#0E141B');
  });

  it('is also the PWA manifest\'s theme and background colour, not the old warm brown', () => {
    const config = readFileSync(resolve(process.cwd(), 'vite.config.js'), 'utf8');
    expect(config).toMatch(/background_color: '#0E141B'/);
    expect(config).toMatch(/theme_color: '#0E141B'/);
    expect(config).not.toMatch(/#181210/i);
  });
});

/** `fg` at `alpha` laid over `bg`, as a #RRGGBB (what `bg-danger/20` paints on a surface). */
const over = (fg, alpha, bg) => {
  const n = (h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  const [f, b] = [n(fg), n(bg)];
  return `#${f.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

describe('caution is the warning role, apart from danger, sun and the verdict words (F2c, retuned in F3b)', () => {
  const hue = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
    const d = max - min;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };

  it('is not the error red, and is not the good-light warm: a warning never reads as a good window', () => {
    expect(token('caution')).not.toBe(token('danger'));
    expect(token('caution')).not.toBe(token('ring-best'));
    expect(token('caution')).not.toBe(token('sun'));
    // Yellower than the ring by at least 8 degrees of hue, and no paler than the 4-star word (so it is not that either).
    expect(hue(token('caution')) - hue(token('ring-best'))).toBeGreaterThanOrEqual(8);
    expect(token('caution')).not.toBe(token('verdict-4'));
  });

  it('reads on the fills the warnings and badges composite it onto (10, 15 and 25% washes)', () => {
    for (const surface of SURFACES) {
      for (const alpha of [0.1, 0.15, 0.25]) {
        const fill = over(token('caution'), alpha, token(surface));
        expect(contrast(token('caution'), fill), `caution on caution/${alpha} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('the verdict word tokens (F3b)', () => {
  it.each([['verdict-5', '#FFB35C'], ['verdict-4', '#F3C27A'], ['verdict-3', '#C8D1DC']])('--color-%s is %s', (name, hex) => {
    expect(token(name)).toBe(hex);
  });

  it('are declared in the static block, so they survive with no scanned Tailwind reference', () => {
    const staticBlock = css.slice(css.indexOf('@theme static {'));
    for (const name of ['verdict-5', 'verdict-4', 'verdict-3']) expect(staticBlock).toContain(`--color-${name}:`);
  });

  it('read at 8:1 or better on bg, surface and chip (11-13px type)', () => {
    for (const name of ['verdict-5', 'verdict-4', 'verdict-3']) {
      for (const surface of SURFACES) {
        expect(contrast(token(name), token(surface)), `${name} on ${surface}`).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it('the status words read on their own 14% washes (the masthead pill)', () => {
    for (const name of ['ok', 'caution', 'danger']) {
      for (const surface of SURFACES) {
        expect(contrast(token(name), over(token(name), 0.14, token(surface))), `${name} on its wash on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('error fills carry readable text (F2c)', () => {
  it('danger-2 on danger/20 (the FAILED pill) clears 4.5:1 on bg, surface and chip', () => {
    for (const surface of SURFACES) {
      expect(contrast(token('danger-2'), over(token('danger'), 0.2, token(surface))), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('danger-2 on danger/15 and danger/20 (error banners, the urgent expiry bar) clears 4.5:1', () => {
    for (const surface of SURFACES) {
      for (const alpha of [0.1, 0.15, 0.2]) {
        expect(contrast(token('danger-2'), over(token('danger'), alpha, token(surface)))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('on-ink reads on the solid danger fill of the destructive button', () => {
    expect(contrast(token('on-ink'), token('danger'))).toBeGreaterThanOrEqual(4.5);
  });
});
