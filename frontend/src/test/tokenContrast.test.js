import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { composite, contrast } from './colourContrast.js';
import { deltaE2000 } from './colourDelta.js';
import { sourceFiles } from './srcFiles.js';
import { regexEscape } from './regexEscape.js';
import { hexToken, themeBlocksText, tokenValue } from './themeCss.js';
import { readCssNoComments } from './cssTestKit.js';
import { THEME_COLOR_META } from '../utils/palette.js';
import { WARNING_LEVELS } from '../utils/warnings.js';

/** Both of the app's sheets (the map's own rules are in `map.css`); the token helpers above read `index.css`. */
const css = readCssNoComments();

/**
 * The Fell palette, measured per theme (docs/engineering/fell-restyle-plan.md, F2b for dark, F4b for light). Reads
 * `index.css` and `index.html`, so a retuned token that loses contrast, or a deleted token that comes back, fails here
 * rather than in a screenshot. Every contrast describe runs for `dark` and `light`; `token(name, theme)` reads the dark
 * block, or the light block's override (a named invariant falls back to its dark value).
 */
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

/** A token's #rrggbb value under a theme. */
const token = (name, theme = 'dark') => hexToken(name, theme);

const SURFACES = ['bg', 'surface', 'chip'];
const THEMES = ['dark', 'light'];

describe('the Fell surfaces', () => {
  it.each([['bg', '#0E141B'], ['surface', '#172029'], ['chip', '#1F2A36']])('dark --color-%s is %s', (name, hex) => {
    expect(token(name)).toBe(hex);
  });

  it.each([['bg', '#F2F5F8'], ['surface', '#FFFFFF'], ['chip', '#E5EAF0']])('light --color-%s is %s', (name, hex) => {
    expect(token(name, 'light')).toBe(hex);
  });
});

describe.each(THEMES)('text colours clear 4.5:1 on bg, surface and chip (%s)', (theme) => {
  const TEXT = ['ink', 'ink-2', 'ink-3', 'danger', 'danger-2', 'caution', 'verdict-5', 'verdict-4', 'ok', 'accent', 'sun',
    'rare', 'yours', 'tide', 'topic-eclipse', 'topic-dust'];

  it.each(TEXT)('%s', (name) => {
    for (const surface of SURFACES) {
      expect(contrast(token(name, theme), token(surface, theme)), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the focus ring clears 4.4:1 on every surface (dark 7:1, light 4.4:1 on chip)', () => {
    for (const surface of SURFACES) {
      expect(contrast(token('focus', theme), token(surface, theme)), `focus on ${surface}`).toBeGreaterThanOrEqual(4.4);
    }
  });

  it('ink-3 on chip is the tightest quiet-text pair, and clears 4.5:1', () => {
    expect(contrast(token('ink-3', theme), token('chip', theme))).toBeGreaterThanOrEqual(4.5);
  });

  it('on-ink reads on the pressed segment fill, and go-ink on the go fill', () => {
    expect(contrast(token('on-ink', theme), token('on', theme))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('go-ink', theme), token('go', theme))).toBeGreaterThanOrEqual(4.5);
  });
});

/**
 * The light theme's other text roles (F4b planner picks), each darkened from its dark twin until it clears 4.5:1 on bg,
 * surface and chip. Dark's own values for these are pinned by the screens they sit on, not here.
 */
describe('the light theme\'s text roles clear 4.5:1 on bg, surface and chip', () => {
  it.each(['topic-aurora', 'topic-air', 'topic-night-sky', 'nudge', 'nudge-2', 'away', 'away-2', 'dawn', 'home',
    'close-to-home', 'close-to-home-light', 'outside-ink',
    'picks-label', 'skyeval-version', 'snow', 'tide-pale', 'astro-bright', 'badge-rare', 'badge-nlc', 'badge-snow',
    'badge-eclipse', 'eclipse-ink', 'tone-amber', 'tone-violet', 'tone-violet-deep', 'tone-blue', 'tone-indigo',
    'aurora-bright', 'aurora-strong-bright', 'test-sky', 'test-ask', 'test-smoke', 'tide-light', 'topic-marker', 'star'])('%s', (name) => {
    for (const surface of SURFACES) {
      expect(contrast(token(name, 'light'), token(surface, 'light')), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(['ring-best', 'mark-rim', 'sky-sun', 'sky-cloud', 'sky-cloud-dark', 'sky-rain', 'sky-snow', 'sky-moon',
    'sky-bolt', 'wx-temperature', 'wx-wind', 'wx-rain', 'star-off', 'scheduler-repeating', 'aurora', 'aurora-strong',
  ])('%s clears 3:1 as a graphic on the surface and the chip', (name) => {
    for (const surface of ['surface', 'chip']) {
      expect(contrast(token(name, 'light'), token(surface, 'light')), `${name} on ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe.each(THEMES)('boundaries and graphics (%s)', (theme) => {
  it('edge clears 3:1 (SC 1.4.11) on bg, surface and chip', () => {
    for (const surface of SURFACES) {
      expect(contrast(token('edge', theme), token(surface, theme)), `edge on ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('ink-4 is decorative only: it is named as such and is below the text floor on chip', () => {
    expect(contrast(token('ink-4', theme), token('chip', theme))).toBeLessThan(3);
  });

  it('line is a hairline, deliberately quiet, and card-line is transparent (dark: the surface step; light: the shadow)', () => {
    expect(contrast(token('line', theme), token('surface', theme))).toBeLessThan(3);
    expect(tokenValue('card-line', theme)).toBe('transparent');
  });

  it('an unlit star reads as a graphic on the surface (3:1)', () => {
    expect(contrast(token('star-off', theme), token('surface', theme))).toBeGreaterThanOrEqual(3);
  });
});

const RETIRED = [
  'panel', 'line-2', 'coral', 'coral-2', 'segment-active', 'runbar-1', 'runbar-2', 'runbar-3', 'runbar-4', 'runbar-5',
  'badge-coral', 'nlc', 'badge-also', 'eclipse', 'outside-veil',
  // Fell F3b: the verdict scale and the badge trio. EXACT names: `verdict-5/4` and `badge-rare/-tide/-nlc/-snow/-eclipse` stay.
  'verdict-go', 'verdict-marginal', 'verdict-standdown', 'badge-go', 'badge-go-hover', 'badge-maybe', 'badge-poor',
  // F3b review: MAYBE moved to verdict-4, so verdict-3 had no consumer.
  'verdict-3',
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

  it('--color-ink-3 is declared once in the theme blocks, once in the light block and once in the night island: no scoped override', () => {
    expect(themeBlocksText.match(/--color-ink-3\s*:/g)).toHaveLength(1);
    expect(css.match(/--color-ink-3\s*:/g)).toHaveLength(3);
  });
});

describe.each(THEMES)('a focus ring on a pressed control reads on the fill (%s)', (theme) => {
  it('focus on the pressed fill is not enough, on-ink is', () => {
    // Dark: the focus blue is lost on the pressed fill. Light: the dark-ink fill lets it just clear 3:1; on-ink is still the ring used.
    if (theme === 'dark') expect(contrast(token('focus', theme), token('on', theme))).toBeLessThan(3);
    expect(contrast(token('on-ink', theme), token('on', theme))).toBeGreaterThanOrEqual(3);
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
  it('is the dark page background until the boot script resolves it', () => {
    expect(html).toMatch(/<meta name="theme-color" content="#0E141B"/i);
    expect(token('bg')).toBe('#0E141B');
  });

  it('is the light page background for a light reader (the store and the boot script write it)', () => {
    expect(THEME_COLOR_META).toEqual({ dark: token('bg'), light: token('bg', 'light') });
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

describe.each(THEMES)('caution is the warning role, apart from danger, sun and the verdict words (%s)', (theme) => {
  it('is not the error red', () => {
    expect(token('caution', theme)).not.toBe(token('danger', theme));
    expect(deltaE2000(token('caution', theme), token('danger', theme))).toBeGreaterThanOrEqual(15);
  });

  it.each(['verdict-5', 'verdict-4', 'sun', 'ring-best'])(
    'is at least 15 CIEDE2000 from %s: a warning never reads as a verdict word or a good window', (name) => {
      expect(deltaE2000(token('caution', theme), token(name, theme)), `caution vs ${name}`).toBeGreaterThanOrEqual(15);
    },
  );

  it('the ΔE helper itself: identical colours are 0 and black to white is large', () => {
    expect(deltaE2000('#E8E24A', '#E8E24A')).toBeCloseTo(0, 6);
    expect(deltaE2000('#000000', '#FFFFFF')).toBeGreaterThan(90);
  });

  it('reads on the fills the warnings and badges composite it onto (10, 15 and 25% washes)', () => {
    for (const surface of SURFACES) {
      for (const alpha of [0.1, 0.15, 0.25]) {
        const fill = over(token('caution', theme), alpha, token(surface, theme));
        expect(contrast(token('caution', theme), fill), `caution on caution/${alpha} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('a served tier drawn as a fill takes the rating marks\' colours (verdict-green-plan.md)', () => {
  it.each([
    ['.wf-win-pill', 'box-shadow: inset 3px 0 0 var(--color-rate-mark-worth)', 'WORTH_IT'],
    ['.wf-win-pill', 'box-shadow: inset 3px 0 0 var(--color-rate-mark-maybe)', 'MAYBE'],
    ['.wf-win-tick', 'background: var(--color-rate-mark-worth)', 'WORTH_IT'],
    ['.wf-win-tick', 'background: var(--color-rate-mark-maybe)', 'MAYBE'],
  ])('%s draws %s for %s', (selector, declaration, tier) => {
    expect(css).toContain(`${selector}[data-tier="${tier}"] { ${declaration}; }`);
  });
});

describe('the verdict word tokens (F3b; light F4b)', () => {
  it.each([['verdict-5', '#94D366'], ['verdict-4', '#EDB95C']])('dark --color-%s is %s', (name, hex) => {
    expect(token(name)).toBe(hex);
  });

  it.each([['verdict-5', '#377019'], ['verdict-4', '#94580E']])('light --color-%s is %s', (name, hex) => {
    expect(token(name, 'light')).toBe(hex);
  });

  it('are declared in the static block, so they survive with no scanned Tailwind reference', () => {
    const staticBlock = css.slice(css.indexOf('@theme static {'));
    for (const name of ['verdict-5', 'verdict-4']) expect(staticBlock).toContain(`--color-${name}:`);
  });

  it('read at 8:1 or better on the dark bg, surface and chip (11-13px type)', () => {
    for (const name of ['verdict-5', 'verdict-4']) {
      for (const surface of SURFACES) {
        expect(contrast(token(name), token(surface)), `${name} on ${surface}`).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it.each(THEMES)('the status words read on their own 14%% washes (the masthead pill) (%s)', (theme) => {
    for (const name of ['ok', 'caution', 'danger']) {
      for (const surface of SURFACES) {
        expect(contrast(token(name, theme), over(token(name, theme), 0.14, token(surface, theme))), `${name} on its wash on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('light verdict words read at 4.5:1 or better on bg, surface and chip (the dark 8:1 is the glow, which light has no use for)', () => {
    for (const name of ['verdict-5', 'verdict-4']) {
      for (const surface of SURFACES) {
        expect(contrast(token(name, 'light'), token(surface, 'light')), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe.each(THEMES)('error fills carry readable text (%s)', (theme) => {
  it('danger-2 on danger/20 (the FAILED pill) clears 4.5:1 on bg, surface and chip', () => {
    for (const surface of SURFACES) {
      expect(contrast(token('danger-2', theme), over(token('danger', theme), 0.2, token(surface, theme))), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('danger-2 on danger/15 and danger/20 (error banners, the urgent expiry bar) clears 4.5:1', () => {
    for (const surface of SURFACES) {
      for (const alpha of [0.1, 0.15, 0.2]) {
        expect(contrast(token('danger-2', theme), over(token('danger', theme), alpha, token(surface, theme)))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('on-ink reads on the solid danger fill of the destructive button', () => {
    expect(contrast(token('on-ink', theme), token('danger', theme))).toBeGreaterThanOrEqual(4.5);
  });
});

/**
 * Faded ink used as TEXT (Fell F4b review H1). Rules once wrote `color-mix(in srgb, var(--color-ink) N%, transparent)`, a
 * colour that is a different grey on every ground and cannot be darkened for light. They now read `--color-ink-aN`: in
 * dark the very same composite (so dark is pixel-identical), in light a solid that clears 4.5:1 on every ground its
 * text sits on, checked here as composites, never as bare tokens.
 */
describe('faded-ink text tokens', () => {
  const STEPS = { a30: 0.3, a42: 0.42, a52: 0.52, a60: 0.6, a62: 0.62, a75: 0.75 };

  it.each(Object.entries(STEPS))('dark ink-%s is exactly the old color-mix composite of ink at %s', (key, alpha) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(token('ink', 'dark').slice(i, i + 2), 16));
    expect(tokenValue(`ink-${key}`, 'dark')).toBe(`rgba(${r}, ${g}, ${b}, ${alpha})`);
  });

  it.each(Object.keys(STEPS))('light ink-%s is a solid and clears 4.5:1 on bg, surface and chip', (key) => {
    expect(tokenValue(`ink-${key}`, 'light')).toMatch(/^#[0-9A-F]{6}$/);
    for (const surface of SURFACES) {
      expect(contrast(token(`ink-${key}`, 'light'), token(surface, 'light')), `ink-${key} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('map region labels (a60, a62) read on every ground the basemap gives them: white halo, land, sea', () => {
    for (const key of ['a60', 'a62']) {
      for (const ground of ['#FFFFFF', '#EFEFEF', '#E8E8E8', '#D0CFD1']) {
        expect(contrast(token(`ink-${key}`, 'light'), ground), `ink-${key} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('no rule reads a faded ink composite as text any more: color-mix(ink N%) is only ever a border, fill or shadow', () => {
    const textMixes = [...css.matchAll(/(?<![-\w])color:\s*color-mix\(in srgb, var\(--color-ink(?:-[0-9])?\) \d+%, transparent\)/g)];
    expect(textMixes.map((m) => m[0])).toEqual([]);
  });
});

describe('the light tide-light, star and topic-marker are text colours too', () => {
  it('tide-light reads on the wash it sits on: the 16% tide chip wash and the Lite pill\'s bg-tide/15', () => {
    const tideLight = token('tide-light', 'light');
    for (const ground of ['surface', 'bg']) {
      expect(contrast(tideLight, composite(token('tide', 'light'), token(ground, 'light'), 0.16)), `16% wash on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tideLight, composite(token('tide', 'light'), token(ground, 'light'), 0.15)), `15% wash on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(token('bg', 'light'), tideLight), 'bg text on a tide-light fill').toBeGreaterThanOrEqual(4.5);
  });

  it('the amber star and topic marker still read as amber (hue between 35 and 50 degrees), not as brown ink', () => {
    for (const name of ['star', 'topic-marker']) {
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(token(name, 'light').slice(i, i + 2), 16));
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const hue = ((60 * (g - b)) / (max - min) + 360) % 360;
      expect(hue, name).toBeGreaterThan(35);
      expect(hue, name).toBeLessThan(50);
    }
  });
});

describe('the away cell\'s dim (light) never lowers its text under 4.5:1', () => {
  it('is a custom property: dark 0.87 as before, light 1, because ink-3 on chip is 4.64:1 with no room to dim', () => {
    expect(css).toMatch(/\.wf-hc-away\s*\{\s*opacity:\s*var\(--opacity-away\);\s*\}/);
    expect(css).toMatch(/:root \{\n {2}color-scheme: dark;[^}]*--opacity-away: 0\.87;/);
    const light = /:root\[data-theme="light"\] \{[^}]*--opacity-away:\s*([\d.]+);/.exec(css);
    expect(Number(light[1])).toBe(1);
    // and were it dimmed, the composite is what would be measured:
    const dimmed = composite(token('ink-3', 'light'), token('chip', 'light'), 0.87);
    expect(contrast(dimmed, token('chip', 'light'))).toBeLessThan(4.5);
  });
});

/**
 * The Met Office warning chip in the This week lane (Fell F5d): the level word on the official colour, in the ink the
 * style guide pairs with it. The colours are the Met Office's own and are not themed, so one measurement serves both themes.
 */
describe('the warning level chip (the official colour and its ink)', () => {
  it.each(Object.entries(WARNING_LEVELS))('%s reads at 4.5:1 or more in its own ink', (level, { hex, ink }) => {
    expect(contrast(ink, hex), level).toBeGreaterThanOrEqual(4.5);
  });

  it('Yellow and Amber take black, as the brief asked: both clear 4.5:1', () => {
    expect(contrast('#000000', WARNING_LEVELS.YELLOW.hex)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#000000', WARNING_LEVELS.AMBER.hex)).toBeGreaterThanOrEqual(4.5);
  });

  it('Red does NOT clear 4.5:1 in black (about 3.6:1), which is why its ink stays white', () => {
    expect(contrast('#000000', WARNING_LEVELS.RED.hex)).toBeLessThan(4.5);
    expect(WARNING_LEVELS.RED.ink).toBe('#ffffff');
  });
});
