/**
 * Shared by the focus-rule suites (`buttonFocusRules`, `formFieldFocusRules`): a string-aware brace walker over source
 * files, a CSS block tree, and Tailwind's own compiler over the real stylesheet.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { expect } from 'vitest';

/** A file-system path for a path relative to this directory. */
export const pathOf = (rel) => fileURLToPath(new URL(rel, import.meta.url));

/** The text of a file given relative to this directory. */
export const read = (rel) => readFileSync(pathOf(rel), 'utf8');

/** Skips the quoted string opening at `i`; returns the index of its closing quote. */
export function skipQuoted(text, i) {
  let j = i + 1;
  while (j < text.length) {
    if (text[j] === text[i]) return j;
    j += text[j] === '\\' ? 2 : 1;
  }
  throw new Error(`unterminated string at ${i}`);
}

/** Skips the template literal opening at `i`, `${…}` included; returns the index of its closing backtick. */
export function skipTemplate(text, i) {
  let j = i + 1;
  while (j < text.length) {
    if (text[j] === '`') return j;
    let next = j + 1;
    if (text[j] === '\\') next = j + 2;
    else if (text[j] === '$' && text[j + 1] === '{') next = skipBraces(text, j + 1) + 1;
    j = next;
  }
  throw new Error(`unterminated template literal at ${i}`);
}

/** Skips the `{…}` opening at `i`, strings and templates inside it included; returns the index of its `}`. */
export function skipBraces(text, i) {
  let depth = 0;
  let j = i;
  while (j < text.length) {
    const ch = text[j];
    let last = j;
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return j;
    } else if (ch === '"' || ch === '\'') last = skipQuoted(text, j);
    else if (ch === '`') last = skipTemplate(text, j);
    j = last + 1;
  }
  throw new Error(`unbalanced braces at ${i}`);
}

/**
 * CSS as a tree of blocks — `{ prelude, declarations, children }` — so a rule is found by its WHOLE
 * prelude at any depth: inside `@layer components`, and inside the nesting Tailwind compiles to.
 * Comments must be stripped first; this file's comments carry both braces and class names.
 */
export function parseCss(css) {
  const root = { prelude: '', declarations: [], children: [] };
  const stack = [root];
  let start = 0;
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    let last = i;
    if (ch === '"' || ch === '\'') {
      last = skipQuoted(css, i);
    } else if (ch === ';' || ch === '{' || ch === '}') {
      const text = css.slice(start, i).trim();
      if (ch === '{') {
        const block = { prelude: text, declarations: [], children: [] };
        stack.at(-1).children.push(block);
        stack.push(block);
      } else {
        if (text) stack.at(-1).declarations.push(text);
        if (ch === '}') stack.pop();
      }
      start = i + 1;
    }
    i = last + 1;
  }
  if (stack.length !== 1) throw new Error(`${stack.length - 1} block(s) never closed`);
  return root;
}

/** CSS with its comments removed. */
export const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Every block of a {@link parseCss} tree, depth first. */
export const allBlocks = (block) => block.children.flatMap((child) => [child, ...allBlocks(child)]);

/** The one block with exactly this prelude; fails when there is none or more than one. */
export function onlyBlock(tree, prelude) {
  const found = allBlocks(tree).filter((block) => block.prelude === prelude);
  expect(found, `exactly one block for ${prelude}`).toHaveLength(1);
  return found[0];
}

/** Every declaration in a block and its descendants, with the preludes of the blocks it sits in. */
export const declarationsIn = (block, path = []) => [
  ...block.declarations.map((declaration) => ({ path, declaration })),
  ...block.children.flatMap((child) => declarationsIn(child, [...path, child.prelude])),
];

/**
 * Tailwind's own compiler over the real stylesheet, with `@import "tailwindcss"` resolved to the installed package:
 * the build's answer, before Lightning CSS flattens the nesting, as a {@link parseCss} tree. `candidates` are utilities
 * generated on demand, the way the real build's content scan would from a `className`.
 */
export async function compileAppCss(candidates = []) {
  const tailwindCss = createRequire(pathOf('../../package.json')).resolve('tailwindcss/index.css');
  const loadStylesheet = async (id, base) => {
    const path = id === 'tailwindcss' ? tailwindCss : resolve(base, id);
    return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
  };
  const compiler = await compile(read('../index.css'), { base: pathOf('..'), loadStylesheet });
  return parseCss(stripComments(compiler.build(candidates)));
}
