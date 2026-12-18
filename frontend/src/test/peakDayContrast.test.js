import { describe, it, expect } from 'vitest';
import { composite, contrast } from './colourContrast.js';
import { css, hexToken } from './themeCss.js';

/**
 * Further ahead's peak day chip, measured per theme (the latent bug the advisory a11y scan caught: the family-coloured peak
 * number and marks were 3.8-4.4:1 in light). The chip's text sits on a wash of its own family colour (12% for the gold /
 * `home` chip, 14% for a merged one, 16% on hover) over the entry's ground: the page ground plus 6% of the host entry's
 * accent. Every ratio is read from `index.css` (tokens through `hexToken`, the wash percentages and which token each
 * selector uses through the rule text), so a retuned token, a changed wash or a rule pointing back at the raw colour fails
 * here.
 */
const FAMILIES = ['coastal', 'aurora', 'air', 'night-sky', 'sun-moon', 'dust', 'eclipse'];
const THEMES = ['dark', 'light'];
const HOST_TINT = 0.06;
const AA = 4.5;

/** The escaped text of a selector, for building an exact-match pattern. */
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The body of the rule whose WHOLE selector is {@code selector} (comments already stripped), whatever the rule order. */
const ruleBody = (selector) => {
  const match = new RegExp(`(?:^|\\n)${escapeRe(selector)}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`no rule for exactly ${selector}`);
  return match[1];
};

/** The `N%` of the `color-mix(... N%, transparent)` in the rule for {@code selector}. */
const washPercent = (selector) => Number(/(\d+)%, transparent\)/.exec(ruleBody(selector))[1]) / 100;

const PEAK = '.wf-cu-day[data-peak="true"]';
const MARKED = `.wf-cu-days[data-marked="true"] ${PEAK}`;
const washes = {
  home: [washPercent(`${PEAK}:not(:disabled) `), washPercent(`${PEAK}:hover:not(:disabled) `)],
  family: [washPercent(`${MARKED}:not(:disabled) `), washPercent(`${MARKED}:hover:not(:disabled) `)],
};

/**
 * Every ground the chip can sit on: the page ground under the host accent's tint for each of the seven hosts (the list
 * rows), and the plain `--color-surface` of the desktop split detail pane.
 */
const grounds = (theme) => [
  ...FAMILIES.map((host) => composite(hexToken(`topic-${host}`, theme), hexToken('bg', theme), HOST_TINT)),
  hexToken('surface', theme),
];

/** The ratios of {@code ink} on {@code colour}'s wash over every ground: rest, hover, and the unwashed disabled chip. */
const ratios = (ink, colour, [rest, hover], theme) => grounds(theme).flatMap((g) => [
  contrast(ink, composite(colour, g, rest)),
  contrast(ink, composite(colour, g, hover)),
  contrast(ink, g),
]);

describe.each(THEMES)('the peak day chip clears 4.5:1 (%s)', (theme) => {
  it('gold (`home`): the number and the third line, on the 12% wash and its hover', () => {
    expect(ruleBody(`${PEAK} .wf-cu-day-dn`)).toContain('var(--color-home-ink)');
    expect(ruleBody('.wf-cu-day-sub')).toContain('var(--color-home-ink)');
    for (const r of ratios(hexToken('home-ink', theme), hexToken('home', theme), washes.home, theme)) {
      expect(r).toBeGreaterThanOrEqual(AA);
    }
  });

  it.each(FAMILIES)('%s: the number and the marks, on the 14% wash and its 16% hover', (family) => {
    const ink = hexToken(`topic-${family}-ink`, theme);
    const colour = hexToken(`topic-${family}`, theme);
    // The number reads the ink through `--wf-cu-peak-ink`, the mark by its own rule; neither reads the raw colour.
    expect(ruleBody(`.wf-cu-day[data-peak-family="${family}"]`)).toContain(`--wf-cu-peak-ink: var(--color-topic-${family}-ink)`);
    expect(ruleBody(`.wf-cu-day-mark[data-family="${family}"]`)).toContain(`var(--color-topic-${family})`);
    expect(ruleBody(`${PEAK} .wf-cu-day-mark[data-family="${family}"]`)).toContain(`var(--color-topic-${family}-ink)`);
    expect(ruleBody(`${MARKED} .wf-cu-day-dn`)).toContain('var(--wf-cu-peak-ink, var(--color-home-ink))');
    for (const r of ratios(ink, colour, washes.family, theme)) expect(r).toBeGreaterThanOrEqual(AA);
  });

  // A merge pairs a tide run (coastal `peak` mark) with a supermoon (sun-moon `full moon` marks), and a full moon can fall
  // on the peak day, so the sun-moon ink also sits on the COASTAL peak wash (ComingUpAssembler.dayMarksOf).
  it('the sun-moon `full moon` mark on the coastal peak wash', () => {
    const ink = hexToken('topic-sun-moon-ink', theme);
    for (const r of ratios(ink, hexToken('topic-coastal', theme), washes.family, theme)) expect(r).toBeGreaterThanOrEqual(AA);
  });

  it('keeps the wash, and so the colour identity, on the raw family colour', () => {
    expect(ruleBody(`${MARKED}:not(:disabled)`)).toContain('var(--wf-cu-peak, var(--color-home))');
    expect(ruleBody(`${MARKED} `)).toContain('border-color: var(--wf-cu-peak, var(--color-home))');
  });
});
