import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readAppCss } from './appCss.js';

/**
 * The masthead's nudge colours, pinned against the stylesheet.
 *
 * <p>The light rule and its literal colour table are gone (Fell F5c), and the sun glyphs and any golden time take the
 * `sun` token, so no literal here can drift from a token. What remains is the unset-postcode nudge, which is calm slate
 * (owner, 2026-12-16): its text the `--color-nudge` token (an alias of `ink-2`) and its hover `--color-nudge-2` (an alias
 * of `ink`). It reads the stylesheet as text because jsdom does not resolve `var()`.
 */

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const cssToken = (css, name) => {
  const match = new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{3,8})\\s*;`).exec(css);
  if (!match) throw new Error(`--${name} is not declared as a hex literal in index.css`);
  return match[1].toUpperCase();
};

describe('the masthead nudge and the sun glyph colours', () => {
  const css = readAppCss();
  const today = read('../components/MastheadToday.jsx');

  it('pins the unset nudge to the calm `nudge` tokens, in the stylesheet and nowhere else', () => {
    expect(css).toMatch(/--color-nudge:\s*var\(--color-ink-2\);/);
    expect(css).toMatch(/--color-nudge-2:\s*var\(--color-ink\);/);
    expect(css).toMatch(/\.wf-today-nudge \{[^}]*border: 1px solid color-mix\(in srgb, var\(--color-nudge\) 75%, transparent\)/);
    expect(css).toMatch(/\.wf-today-nudge \{[^}]*background: color-mix\(in srgb, var\(--color-nudge\) 12%, transparent\)/);
    expect(css).toMatch(/\.wf-today-nudge \{[^}]*color: var\(--color-nudge\);/);
    expect(css).toMatch(/\.wf-today-nudge:hover \{[^}]*color: var\(--color-nudge-2\);/);
    expect(today).not.toMatch(/wf-today-nudge[^'"`]*text-\[/);
    expect(today).toContain('data-unset="true"');
  });

  it('draws the sun glyphs in --color-sun and the dark topic marker at the same amber, with no amber literal left', () => {
    expect(css).toMatch(/\.wf-today-glyph \{[^}]*color: var\(--color-sun\)/);
    expect(css.match(/--color-topic-marker: #F2A94B;/g)).toHaveLength(2);
    expect(css).not.toMatch(/#E0A542/i);
  });

  it('reads a token that really is declared, so the parse cannot silently pass', () => {
    expect(cssToken(css, 'color-sun')).toMatch(/^#[0-9A-F]{6}$/);
  });
});
