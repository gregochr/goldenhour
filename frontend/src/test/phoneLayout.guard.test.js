// @vitest-environment node
// "Phone layout" is one definition, by shape (utils/phoneLayout.js). CSS cannot import a JS string, so this guard holds
// the written copies to it. In `src` it fails:
// - a media query (CSS, or a JS string) naming 639, 640, 759 or 760px (fractions and the rem/em spellings of the phone
//   boundary included) that is not one of the five in utils/phoneLayout.js;
// - a window-width Tailwind variant at 639/640 (`sm`, `max-sm`, `not-sm`, `min-[…]`, `max-[…]`), in a class string,
//   `@apply`, `@variant` or `@custom-variant`. It does not ban `759px` variants: an unrelated screen has one;
// - a comparison of `innerWidth` with a literal 639 or 640;
// - a class list whose outcome the order of `phone:` / `not-phone:` in the build would decide.
// It reads literals only: a query or class assembled from pieces is not seen. Container queries (`@min-[640px]:`,
// `@container`) are about a box, not the window, and are exempt.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import postcss from 'postcss';
import * as espree from 'espree';
import { compile } from '@tailwindcss/node';
import {
  PHONE_QUERY, NOT_PHONE_QUERY, TABLET_QUERY, UPRIGHT_WIDE_PHONE_QUERY, SPLIT_SHEET_QUERY, COMPACT_QUERY,
} from '../utils/phoneLayout.js';

const SRC = resolve(process.cwd(), 'src');
const ALLOWED = [PHONE_QUERY, NOT_PHONE_QUERY, TABLET_QUERY, UPRIGHT_WIDE_PHONE_QUERY, SPLIT_SHEET_QUERY, COMPACT_QUERY];
/** A window width at the phone boundary, in px (whole or fractional) or in rem/em (40 is 640px). */
const BOUNDARY = /\b(?:639|640|759|760)(?:\.\d+)?px\b|\b(?:40|39\.\d+)r?em\b/;
/** A class token whose variant is about the window's width alone, stacked or not (`hover:sm:x` counts). */
const WIDTH_ONLY_VARIANT =
  /(?:^|:)(?:(?:not-)?(?:max-)?sm|(?:not-)?(?:max|min)-\[(?:(?:639|640)(?:\.\d+)?px|(?:40|39\.\d+)r?em)\]):/;
/** `innerWidth` set against the phone boundary, either way round. */
const comparesBoundary = (node) => {
  if (node.type !== 'BinaryExpression' || !/^([<>]=?|[=!]==?)$/.test(node.operator)) return false;
  const isWidth = (n) => (n.type === 'Identifier' && n.name === 'innerWidth')
    || (n.type === 'MemberExpression' && n.property.name === 'innerWidth');
  const isBoundary = (n) => n.type === 'Literal' && typeof n.value === 'number' && n.value >= 639 && n.value <= 640;
  const { left, right } = node;
  return (isWidth(left) && isBoundary(right)) || (isWidth(right) && isBoundary(left));
};

/** Every `.css`, `.js` and `.jsx` file under `src`, tests aside. */
function sourceFiles(dir = SRC) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path === join(SRC, 'test') ? [] : sourceFiles(path);
    return /\.(css|js|jsx)$/.test(entry.name) ? [path] : [];
  });
}

/** The strings (and template parts) of a script, comments never among them, and its width comparisons. */
function readScript(code) {
  const out = [];
  const comparisons = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node.type !== 'string') return undefined;
    if (node.type === 'Literal' && typeof node.value === 'string') out.push(node.value);
    if (node.type === 'TemplateElement') out.push(node.value.cooked ?? '');
    if (comparesBoundary(node)) comparisons.push(`innerWidth ${node.operator}`);
    return Object.values(node).forEach((child) => child && typeof child === 'object' && visit(child));
  };
  visit(espree.parse(code, { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } }));
  return { strings: out, comparisons };
}

/** The media conditions, class lists and width comparisons a file holds. */
function readSource(code, isCss) {
  if (!isCss) {
    const { strings, comparisons } = readScript(code);
    const queries = strings.filter((s) => /\(\s*(min|max)-width|\(\s*width\b|<=?\s*width\b/.test(s));
    return { queries, classLists: strings, comparisons };
  }
  const queries = [];
  const classLists = [];
  postcss.parse(code).walkAtRules((at) => {
    if (at.name === 'media') queries.push(at.params.trim());
    if (at.name === 'apply') classLists.push(at.params);
    // `@variant sm { … }` is the class variant written as a rule.
    if (at.name === 'variant') classLists.push(`${at.params.trim()}:`);
    // The shorthand `@custom-variant name (@media …)` holds its query in the params; the block form is walked above.
    if (at.name === 'custom-variant') {
      const rest = ALLOWED.reduce((params, q) => params.replaceAll(`(@media ${q})`, ''), at.params);
      if (BOUNDARY.test(rest)) queries.push(at.params.trim());
    }
  });
  return { queries, classLists, comparisons: [] };
}

/** What in `code` breaks the one definition, as short strings. */
function violations(code, isCss) {
  const { queries, classLists, comparisons } = readSource(code, isCss);
  const badQueries = queries.filter((q) => BOUNDARY.test(q) && !ALLOWED.includes(q)).map((q) => `query ${q}`);
  const badTokens = classLists
    .flatMap((list) => list.split(/\s+/))
    .filter((token) => WIDTH_ONLY_VARIANT.test(token))
    .map((token) => `class ${token}`);
  return [...badQueries, ...badTokens, ...comparisons];
}

describe('the one definition of phone layout', () => {
  it('is what every stylesheet, class string and query in src writes', () => {
    const found = sourceFiles().flatMap((file) => violations(readFileSync(file, 'utf8'), file.endsWith('.css'))
      .map((v) => `${relative(process.cwd(), file)}: ${v}`));
    expect(found).toEqual([]);
  });

  it.each([
    ['@media (max-width: 639px) { a { color: red; } }', true],
    ['@media (min-width: 640px) { a { color: red; } }', true],
    ['@media (min-width: 640px) and (max-width: 1023px) { a { color: red; } }', true],
    ['@media (width < 640px) { a { color: red; } }', true],
    ['a { @apply text-base sm:text-sm; }', true],
    ["const q = '(max-width: 639px)';", false],
    ["const c = 'p-2 sm:p-4';", false],
    ["const c = 'max-sm:hidden';", false],
    ["const c = 'max-[639px]:min-h-11';", false],
    ["const c = 'min-[640px]:absolute';", false],
    ["const c = 'hover:sm:underline';", false],
    ['const c = `p-2 ${x} max-[639px]:p-0`;', false],
    ['<div className="sm:hidden" />', false],
    ["const c = 'not-sm:hidden';", false],
    ["const c = 'max-[40rem]:p-0';", false],
    ["const c = 'min-[40em]:flex';", false],
    ["const c = 'max-[39.9375rem]:p-0';", false],
    ["const c = 'max-[639.98px]:p-0';", false],
    ["const q = '(max-width: 639.98px)';", false],
    ["const q = '(min-width: 40em)';", false],
    ["const q = '(640px <= width)';", false],
    ['@media (max-width: 639.98px) { a { color: red; } }', true],
    ['@media (width < 40em) { a { color: red; } }', true],
    ['const a = window.innerWidth < 640;', false],
    ['const a = 639 >= innerWidth;', false],
    ['a { @variant sm { color: red; } }', true],
    ['a { @variant max-sm { color: red; } }', true],
    ['@custom-variant narrow (@media (max-width: 639px));', true],
    ['@custom-variant narrow { @media (max-width: 639px) { @slot; } }', true],
  ])('fails %s', (code, isCss) => {
    expect(violations(code, isCss)).not.toEqual([]);
  });

  it.each([
    [`@media ${PHONE_QUERY} { a { color: red; } }`, true],
    [`@media ${NOT_PHONE_QUERY} { a { color: red; } }`, true],
    [`@media ${TABLET_QUERY} { a { color: red; } }`, true],
    [`@media ${UPRIGHT_WIDE_PHONE_QUERY} { a { color: red; } }`, true],
    [`@media ${SPLIT_SHEET_QUERY} { a { color: red; } }`, true],
    [`@media ${COMPACT_QUERY} { a { color: red; } }`, true],
    ['@container (min-width: 640px) { a { color: red; } }', true],
    ['/* @media (max-width: 639px) */ a { color: red; }', true],
    ["const c = '@min-[640px]:table-cell @max-[640px]:hidden not-phone:hidden phone:p-0 w-[640px] text-sm';", false],
    ["// was (max-width: 639px) and sm:p-4\nconst a = 1;", false],
    ['const a = window.innerWidth < 1024;', false],
    ["const c = '@sm:flex max-[759px]:hidden';", false],
    [`@custom-variant narrow (@media ${PHONE_QUERY});`, true],
    ['a { @variant phone { color: red; } }', true],
  ])('passes %s', (code, isCss) => {
    expect(violations(code, isCss)).toEqual([]);
  });
});

// ── The variants themselves, and the order trap they bring ──

/** A compiler over the real `index.css`, so `phone:` and `not-phone:` mean what the app's build gives them. */
let compiler;
beforeAll(async () => {
  compiler = await compile(readFileSync(join(SRC, 'index.css'), 'utf8'), { base: SRC, onDependency() {} });
});

/** The class a rule's selector is for, without the pseudo-class a state variant adds (`.hover\:x:hover`). */
const CLASS_OF = /^\.(?:\\.|[\w-])+(?=$|:)/;

/**
 * `token` → the media conditions and the declarations Tailwind builds for it. One `build` and one parse however many tokens:
 * `build` is cumulative and emits everything it has been given, so a call per token costs the square of their number.
 */
function builtAll(tokens) {
  const bySelector = new Map();
  postcss.parse(compiler.build(tokens)).walkRules((rule) => {
    const selector = CLASS_OF.exec(rule.selector)?.[0];
    if (!selector) return;
    const out = bySelector.get(selector) ?? { queries: [], decls: [] };
    for (let node = rule.parent; node; node = node.parent) if (node.name === 'media') out.queries.push(node.params);
    rule.walkAtRules('media', (at) => out.queries.push(at.params));
    rule.walkDecls((decl) => { if (!decl.prop.startsWith('--')) out.decls.push([decl.prop, decl.value]); });
    bySelector.set(selector, out);
  });
  return (token) => bySelector.get(`.${token.replace(/[^\w-]/g, (c) => `\\${c}`)}`) ?? { queries: [], decls: [] };
}

/** A property as the longhands it sets, so `p-4` and `pl-3` are seen to clash. */
function longhands(prop) {
  const box = /^(padding|margin)(?:-(inline|block|left|right|top|bottom))?$/.exec(prop);
  if (box) {
    const sides = { inline: ['left', 'right'], block: ['top', 'bottom'] }[box[2]] ?? (box[2] ? [box[2]] : ['left', 'right', 'top', 'bottom']);
    return sides.map((side) => `${box[1]}-${side}`);
  }
  return prop === 'gap' ? ['column-gap', 'row-gap'] : [prop];
}

/**
 * The properties one class list sets two ways in an order the custom variants get wrong. Tailwind emits `phone:` and
 * `not-phone:` after `lg:` and the container variants, so `not-phone:` beats `lg:` and either beats `@min-[…]:`, whatever
 * the class list says, prefixed (`hover:not-phone:`) or not. A stacked `phone:@max-[…]:` is left alone: it is written as
 * one condition on top of the other.
 */
function clashesOf(tokens, built) {
  const setBy = (keep) => tokens.filter(keep).flatMap((token) => built(token).decls
    .flatMap(([prop, value]) => longhands(prop).map((p) => ({ token, p, value }))));
  const clashes = (mine, theirs) => mine.flatMap((a) => theirs
    .filter((b) => a.p === b.p && a.value !== b.value)
    .map((b) => `${a.token} beats ${b.token} (${a.p})`));
  const has = (name) => (t) => t.split(':').slice(0, -1).includes(name) && !t.includes(':@');
  const container = setBy((t) => /(^|:)@(min|max)-/.test(t));
  return [
    ...clashes(setBy(has('not-phone')), setBy((t) => /(^|:)(md|lg|xl|2xl):/.test(t))),
    ...clashes(setBy(has('not-phone')), container),
    ...clashes(setBy(has('phone')), container),
  ];
}

const tokensOf = (classList) => classList.split(/\s+/).filter(Boolean);
/** Only a list with `phone` or `not-phone` among some token's variants can clash. */
const hasPhoneVariant = (tokens) => tokens.some((t) => t.split(':').slice(0, -1).some((v) => v === 'phone' || v === 'not-phone'));

/** The clashes of each class list, in order, all of them built together. */
function orderClashes(classLists) {
  const lists = classLists.map(tokensOf);
  const built = builtAll([...new Set(lists.filter(hasPhoneVariant).flat())]);
  return lists.map((tokens) => (hasPhoneVariant(tokens) ? clashesOf(tokens, built) : []));
}

describe('the phone variants', () => {
  it('compile to the two queries in utils/phoneLayout.js', () => {
    const built = builtAll(['phone:hidden', 'not-phone:hidden']);
    expect(built('phone:hidden').queries).toEqual([PHONE_QUERY]);
    expect(built('not-phone:hidden').queries).toEqual([NOT_PHONE_QUERY]);
  });

  it('never leave one class list to be decided by the order Tailwind emits them in', () => {
    const lists = sourceFiles().flatMap((file) => readSource(readFileSync(file, 'utf8'), file.endsWith('.css')).classLists
      .map((list) => ({ file: relative(process.cwd(), file), list })));
    const clashes = orderClashes(lists.map(({ list }) => list));
    const found = clashes.flatMap((mine, i) => mine.map((clash) => `${lists[i].file}: ${clash}`));
    expect(found).toEqual([]);
  });

  it.each([
    'text-[21px] not-phone:text-[25px] lg:text-[28px]',
    'grid-cols-3 phone:grid-cols-2 @min-[600px]:grid-cols-4',
    'phone:p-0 @min-[600px]:pl-4',
    'not-phone:grid-cols-2 @min-[600px]:grid-cols-4',
    'hover:not-phone:text-[25px] lg:text-[28px]',
    'hover:phone:p-0 @min-[600px]:pl-4',
  ])('would catch %s', (classList) => {
    expect(orderClashes([classList])[0]).not.toEqual([]);
  });

  it.each([
    'text-[25px] phone:text-[21px] lg:text-[28px]',
    'grid-cols-3 phone:@max-[600px]:grid-cols-2 @min-[600px]:grid-cols-4',
    'pl-8 phone:pl-3 @max-[480px]:pl-3',
  ])('passes %s', (classList) => {
    expect(orderClashes([classList])[0]).toEqual([]);
  });
});
