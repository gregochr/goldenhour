// The theme blocks of index.css as data, for the colour tests (Fell F4b): the DARK values (the two `@theme` blocks), the
// LIGHT block's overrides and the night-island block, each as {name -> value}. Pure parsing, no assertions.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LIGHT_BLOCK_SELECTOR, NIGHT_ISLAND_SELECTORS } from './controlsStandard.scan.js';

/** index.css with its comments stripped. */
export const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The text between the braces of the block that opens with {@code opener}, or null. */
export function blockBody(text, opener) {
  const at = text.indexOf(opener);
  if (at < 0) return null;
  const open = text.indexOf('{', at + opener.length - 1);
  let depth = 1;
  let j = open + 1;
  for (; j < text.length && depth > 0; j += 1) {
    if (text[j] === '{') depth += 1;
    else if (text[j] === '}') depth -= 1;
  }
  return text.slice(open + 1, j - 1);
}

/** Every `--color-NAME: value;` declaration in {@code body}, as a Map name -> value text. */
export function colourDeclarations(body) {
  const out = new Map();
  for (const m of (body ?? '').matchAll(/--color-([a-z0-9-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim());
  return out;
}

/** The text of the two `@theme` blocks (the dark values). */
export const themeBlocksText = ['@theme {', '@theme static {'].map((o) => blockBody(css, o)).join('\n');
/** The light block's body, and the island block's. */
export const lightBody = blockBody(css, `${LIGHT_BLOCK_SELECTOR} {`);
export const islandBody = blockBody(css, `${NIGHT_ISLAND_SELECTORS[0].replace(/\s+/g, ' ')},\n${NIGHT_ISLAND_SELECTORS[1]} {`)
  ?? blockBody(css, `${NIGHT_ISLAND_SELECTORS[1]} {`);

export const DARK = colourDeclarations(themeBlocksText);
export const LIGHT = colourDeclarations(lightBody);
export const ISLAND = colourDeclarations(islandBody);

/**
 * A token's value under a theme: the dark block's, or for light the light block's override, falling back to the dark value
 * for a named invariant, and following an alias (`var(--color-tide)`) to the token it names.
 *
 * @param {string} name the token without `--color-`
 * @param {'dark'|'light'} [theme] the theme
 * @returns {string} the value, as written
 */
export function tokenValue(name, theme = 'dark') {
  const value = (theme === 'light' && LIGHT.get(name)) || DARK.get(name);
  if (value === undefined) throw new Error(`--color-${name} is not declared in index.css`);
  const alias = /^var\(--color-([a-z0-9-]+)\)$/.exec(value);
  return alias ? tokenValue(alias[1], theme) : value;
}

/** A token's #RRGGBB under a theme; throws for anything that is not a 6-digit hex literal. */
export function hexToken(name, theme = 'dark') {
  const value = tokenValue(name, theme);
  if (!/^#[0-9A-Fa-f]{6}$/.test(value)) throw new Error(`--color-${name} is not a hex literal under ${theme}: ${value}`);
  return value.toUpperCase();
}
