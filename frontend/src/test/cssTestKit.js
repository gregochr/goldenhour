import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { readAppCss } from './appCss.js';

/**
 * Shared helpers for the tests that read `getComputedStyle` against slices of the REAL `index.css`.
 *
 * jsdom 31 resolves custom properties, so `getComputedStyle(el).color` is a colour (and `min-height`
 * a length), no longer the declared `var(--token)` text. A token that is not defined anywhere in the
 * test DOM resolves to nothing (black, or the property's initial value), which cannot tell
 * `--color-ink` from `--color-ink-2`. `injectRealTokens()` therefore copies the
 * stylesheet's own `@theme` declarations onto `:root`, so each token resolves to its REAL value and
 * `tokenColor()` gives the value a rule must resolve to when it picked the right token.
 */

/**
 * A stylesheet's text with comments stripped (they carry both braces and class names): the app's two sheets as one
 * ({@code readAppCss}) unless {@code path} names another file.
 */
export function readCssNoComments(path) {
  if (path) expect(existsSync(path), `${path} not found: run vitest from frontend/`).toBe(true);
  const text = path ? readFileSync(path, 'utf8') : readAppCss();
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The body of every top-level `@theme ... { }` block in `css`, brace-aware. */
function themeBodies(css) {
  const bodies = [];
  let depth = 0;
  let selectorStart = 0;
  let blockStart = -1;
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === '{') {
      depth += 1;
      if (depth === 1) blockStart = i;
    } else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        // The header can trail a brace-less `@import ...;`, so match the `@theme` at its end.
        if (/(^|;)\s*@theme\b[^;]*$/.test(css.slice(selectorStart, blockStart))) {
          bodies.push(css.slice(blockStart + 1, i));
        }
        selectorStart = i + 1;
      }
    }
  }
  return bodies;
}

/** Every `--name: value` declared inside the stylesheet's `@theme` blocks, as a name to value map. */
export function themeTokens() {
  const tokens = {};
  themeBodies(readCssNoComments()).forEach((body) => {
    body.split(';').forEach((decl) => {
      const m = decl.match(/^\s*(--[\w-]+)\s*:([\s\S]*)$/);
      // An all-blank value keeps its last blank, so the token still counts as declared.
      if (m?.[2]) tokens[m[1]] = m[2].trim() || m[2].slice(-1);
    });
  });
  return tokens;
}

/**
 * Puts the real `@theme` tokens on `:root` for the duration of a suite. Returns the `<style>` element;
 * remove it in `afterAll`. Throws if the stylesheet yields no tokens, so a parser that stopped
 * matching cannot leave every colour unresolved and every comparison passing for the wrong reason.
 */
export function injectRealTokens() {
  const tokens = themeTokens();
  const names = Object.keys(tokens);
  if (names.length === 0 || !tokens['--color-ink'] || !tokens['--color-ink-2']) {
    throw new Error('index.css @theme tokens were not found');
  }
  const el = document.createElement('style');
  el.textContent = `:root { ${names.map((n) => `${n}: ${tokens[n]};`).join(' ')} }`;
  document.head.appendChild(el);
  return el;
}

/**
 * What `color: var(<name>)` resolves to once `injectRealTokens()` is in place, in jsdom's own
 * serialisation. Fails loudly when the token resolves to nothing.
 */
export function tokenColor(name) {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  document.body.appendChild(probe);
  const value = window.getComputedStyle(probe).color;
  probe.remove();
  if (!value || value === 'rgb(0, 0, 0)') {
    throw new Error(`${name} did not resolve to a colour (got "${value}")`);
  }
  return value;
}

/**
 * jsdom 31 serialises a number to six significant digits (`51.96220373529105%` reads back as
 * `51.9622%`, `4.000000000000014px` as `4px`). Use this to build the string a style should read
 * back from a computed figure.
 */
export function cssNumber(n) {
  return String(Number(n.toPrecision(6)));
}

/**
 * Every top-level block of {@code css} (comments already stripped) as {@code {selector, body}}, brace-aware; an at-rule
 * carries its nested rules verbatim in {@code body}.
 */
export function topLevelBlocks(css) {
  const out = [];
  let pos = 0;
  for (let open = css.indexOf('{', pos); open >= 0; open = css.indexOf('{', pos)) {
    let depth = 1;
    let end = open + 1;
    while (depth > 0 && end < css.length) {
      depth += (css[end] === '{') - (css[end] === '}');
      end += 1;
    }
    out.push({ selector: css.slice(pos, open).trim(), body: css.slice(open + 1, end - 1) });
    pos = end;
  }
  return out;
}

/** `{selector, body}` blocks back as CSS text, in order, ready to inject or search. */
export function blocksText(blocks) {
  return blocks.map((b) => `${b.selector} {${b.body}}`).join('\n');
}

/**
 * Every top-level rule of a stylesheet (index.css by default) whose selector contains {@code needle}, or passes it
 * when it is a function, one string per rule. An at-rule is judged by its own header, so a rule inside one is not
 * picked up.
 */
export function sliceRuleList(needle, path) {
  const hit = typeof needle === 'function' ? needle : (selector) => selector.includes(needle);
  return topLevelBlocks(readCssNoComments(path)).filter((b) => hit(b.selector)).map((b) => blocksText([b]));
}

/** {@link sliceRuleList} as one piece of CSS text, ready to inject or search. */
export function sliceRules(needle, path) {
  return sliceRuleList(needle, path).join('\n');
}

/**
 * The top-level rules of {@code css} in source order, with the rules of each at-rule whose header passes
 * {@code applies} unwrapped in place: what the cascade sees once those queries match. Other at-rules are dropped.
 */
export function flattenRules(css, applies = () => false) {
  return topLevelBlocks(css).flatMap((b) => {
    if (!b.selector.startsWith('@')) return [b];
    return applies(b.selector) ? topLevelBlocks(b.body) : [];
  });
}

/** Only the rules inside the `@media` blocks whose header contains {@code needle}. */
export function rulesInMedia(css, needle) {
  return topLevelBlocks(css)
    .filter((b) => b.selector.startsWith('@media') && b.selector.includes(needle))
    .flatMap((b) => topLevelBlocks(b.body));
}

/** The body of every innermost rule (at any depth) whose selector list has exactly {@code selector} as an entry. */
export function ruleBodies(css, selector) {
  // Text and braces alternate; an innermost rule is a selector, `{`, a body, `}` with no brace between.
  const parts = css.split(/([{}])/);
  return parts.flatMap((part, i) => {
    const matches = part === '{' && parts[i + 2] === '}'
      && parts[i - 1].split(',').some((entry) => entry.trim() === selector);
    return matches ? [parts[i + 1]] : [];
  });
}

/** The text between the braces opened at {@code open} (the index of a `{`). */
export function blockFrom(text, open) {
  let depth = 1;
  let i = open + 1;
  while (depth > 0 && i < text.length) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') depth -= 1;
    i += 1;
  }
  return text.slice(open + 1, i - 1);
}

/** Appends a `<style>` carrying {@code text} to the head and returns it, for the suite to remove. */
export function injectStyle(text) {
  const el = document.createElement('style');
  el.textContent = text;
  document.head.appendChild(el);
  return el;
}

/** The text of a file given relative to this directory (`../index.css`). */
export function readRelative(rel) {
  // The path goes through a parameter, never a literal: Vite statically rewrites
  // `new URL('<literal>', import.meta.url)` into an asset reference, which is not a file URL.
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
}

/** The text of the first rule with exactly this selector at the start of a line, up to its `}`. */
export function lineRuleBody(css, selector) {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, `${selector} is declared in index.css`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
}

/** The body of the first rule whose selector LIST is exactly {@code selector}, in whitespace-collapsed CSS. */
export function firstRuleBody(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(^|[};]) ?${escaped} ?\\{([^}]*)\\}`).exec(source);
  expect(m, `no rule found for "${selector}"`).not.toBeNull();
  return m[2];
}

/** The declared value of {@code prop} inside a whitespace-collapsed rule body, trimmed, or null. */
export function declaredIn(body, prop) {
  const m = new RegExp(`(?:^|;) ?${prop} ?: ?([^;]+)`).exec(body);
  return m ? m[1].trim() : null;
}
