import { describe, it, expect } from 'vitest';
import { composite, contrast } from './colourContrast.js';
import { css, hexToken } from './themeCss.js';

/**
 * Further ahead's row figure and detail figure, measured per theme (the advisory a11y scan caught the raw family colour at
 * 4.39:1 on a hovered light row). A hovered row stacks two 6% accent tints, its own on the entry's, over the page ground.
 * The ratios are read from `index.css` (tokens through `hexToken`, and which token each selector uses through the rule
 * text), so a retuned token or a rule pointing back at the raw colour fails here.
 */
const FAMILIES = ['coastal', 'aurora', 'air', 'night-sky', 'sun-moon', 'dust', 'eclipse', 'season'];
const AA = 4.5;

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The body of the rule whose whole selector is {@code selector}, indented or not. */
const ruleBody = (selector) => {
  const match = new RegExp(`(?:^|\\n)[ \\t]*${escapeRe(selector)}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`no rule for exactly ${selector}`);
  return match[1];
};

/** The accent tint percentage of a rule's background. */
const tint = (selector) => Number(/var\(--wf-cu-accent\) (\d+)%, transparent/.exec(ruleBody(selector))[1]) / 100;

const familyRule = (family) => ruleBody(`.wf-cu-ent[data-family="${family}"], .wf-cu-detail[data-family="${family}"]`);

/** The token a `color:` declaration resolves to inside an entry of {@code family}. */
const figureToken = (selector, family) => {
  const [, variable] = /(?:^|[\s;])color: var\((--wf-cu-[a-z]+), var\(--color-ink\)\);/.exec(ruleBody(selector));
  return new RegExp(`${variable}: var\\(--color-([a-z0-9-]+)\\)`).exec(familyRule(family))[1];
};

describe.each(['dark', 'light'])('the Further ahead figure clears 4.5:1 (%s)', (theme) => {
  it.each(FAMILIES)('%s: the row at rest and hovered, and the desktop detail', (family) => {
    const accent = hexToken(`topic-${family}`, theme);
    const rest = composite(accent, hexToken('bg', theme), tint('.wf-cu-ent'));
    const hovered = composite(accent, rest, tint('.wf-cu-row:hover, .wf-cu-drow:hover'));
    const row = hexToken(figureToken('.wf-cu-metric', family), theme);
    expect(contrast(row, rest)).toBeGreaterThanOrEqual(AA);
    expect(contrast(row, hovered)).toBeGreaterThanOrEqual(AA);
    const detail = hexToken(figureToken('.wf-cu-dmetric', family), theme);
    expect(contrast(detail, hexToken('surface', theme))).toBeGreaterThanOrEqual(AA);
  });

  // The opened panel's accent-coloured words keep the raw colour: no hover reaches them, so their grounds are the
  // entry's single tint (stacked layouts) and the surface (desktop detail).
  it.each(FAMILIES)('%s: the panel\'s accent text on its own grounds', (family) => {
    const accent = hexToken(`topic-${family}`, theme);
    const rest = composite(accent, hexToken('bg', theme), tint('.wf-cu-ent'));
    for (const selector of ['.wf-cu-facts [data-tone="accent"]', '.wf-cu-action', '.wf-cu-days-lead']) {
      expect(ruleBody(selector)).toContain('var(--wf-cu-accent,');
    }
    expect(contrast(accent, rest)).toBeGreaterThanOrEqual(AA);
    expect(contrast(accent, hexToken('surface', theme))).toBeGreaterThanOrEqual(AA);
  });
});

describe('which colour the Further ahead figure is', () => {
  const figureHex = (selector, family, theme) => hexToken(figureToken(selector, family), theme);

  it.each(FAMILIES)('%s: the raw family colour in dark', (family) => {
    for (const selector of ['.wf-cu-metric', '.wf-cu-dmetric']) {
      expect(figureHex(selector, family, 'dark')).toBe(hexToken(`topic-${family}`, 'dark'));
    }
  });

  it.each(FAMILIES)('%s: the family text ink in light', (family) => {
    for (const selector of ['.wf-cu-metric', '.wf-cu-dmetric']) {
      expect(figureHex(selector, family, 'light')).toBe(hexToken(`topic-${family}-ink`, 'light'));
    }
  });
});
