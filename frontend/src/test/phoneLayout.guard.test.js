// @vitest-environment node
// "Phone layout" is one definition, by shape (utils/phoneLayout.js). CSS cannot import a JS string, so this guard holds
// every written copy to it: any other 639/640/759/760 media condition, or a width-only Tailwind prefix, in `src` fails.
// Container queries (`@min-[640px]:`, `@max-[640px]:`, `@container`) are about a box, not the window, and are exempt.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import postcss from 'postcss';
import * as espree from 'espree';
import { compile } from '@tailwindcss/node';
import {
  PHONE_QUERY, NOT_PHONE_QUERY, TABLET_QUERY, UPRIGHT_WIDE_PHONE_QUERY,
} from '../utils/phoneLayout.js';

const SRC = resolve(process.cwd(), 'src');
const ALLOWED = [PHONE_QUERY, NOT_PHONE_QUERY, TABLET_QUERY, UPRIGHT_WIDE_PHONE_QUERY];
/** A window width at the phone boundary, in px or as Tailwind's `sm` in rem. */
const BOUNDARY = /\b(639|640|759|760)px\b|\b40rem\b/;
/** A class token whose variant is about the window's width alone, stacked or not (`hover:sm:x` counts). */
const WIDTH_ONLY_VARIANT = /(?:^|:)(?:sm|max-sm|(?:max|min)-\[(?:639|640)px\]):/;

/** Every `.css`, `.js` and `.jsx` file under `src`, tests aside. */
function sourceFiles(dir = SRC) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path === join(SRC, 'test') ? [] : sourceFiles(path);
    return /\.(css|js|jsx)$/.test(entry.name) ? [path] : [];
  });
}

/** The strings (and template parts) of a script, comments never among them. */
function stringsOf(code) {
  const out = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node.type !== 'string') return undefined;
    if (node.type === 'Literal' && typeof node.value === 'string') out.push(node.value);
    if (node.type === 'TemplateElement') out.push(node.value.cooked ?? '');
    return Object.values(node).forEach((child) => child && typeof child === 'object' && visit(child));
  };
  visit(espree.parse(code, { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } }));
  return out;
}

/** The media conditions and the class lists a file holds. */
function readSource(code, isCss) {
  if (!isCss) {
    const strings = stringsOf(code);
    return { queries: strings.filter((s) => /\(\s*(min|max)-width|\(\s*width\b/.test(s)), classLists: strings };
  }
  const queries = [];
  const classLists = [];
  postcss.parse(code).walkAtRules((at) => {
    if (at.name === 'media') queries.push(at.params.trim());
    if (at.name === 'apply') classLists.push(at.params);
  });
  return { queries, classLists };
}

/** What in `code` breaks the one definition, as short strings. */
function violations(code, isCss) {
  const { queries, classLists } = readSource(code, isCss);
  const badQueries = queries.filter((q) => BOUNDARY.test(q) && !ALLOWED.includes(q)).map((q) => `query ${q}`);
  const badTokens = classLists
    .flatMap((list) => list.split(/\s+/))
    .filter((token) => WIDTH_ONLY_VARIANT.test(token))
    .map((token) => `class ${token}`);
  return [...badQueries, ...badTokens];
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
  ])('fails %s', (code, isCss) => {
    expect(violations(code, isCss)).not.toEqual([]);
  });

  it.each([
    [`@media ${PHONE_QUERY} { a { color: red; } }`, true],
    [`@media ${NOT_PHONE_QUERY} { a { color: red; } }`, true],
    [`@media ${TABLET_QUERY} { a { color: red; } }`, true],
    [`@media ${UPRIGHT_WIDE_PHONE_QUERY} { a { color: red; } }`, true],
    ['@container (min-width: 640px) { a { color: red; } }', true],
    ['/* @media (max-width: 639px) */ a { color: red; }', true],
    ["const c = '@min-[640px]:table-cell @max-[640px]:hidden not-phone:hidden phone:p-0 w-[640px] text-sm';", false],
    ["// was (max-width: 639px) and sm:p-4\nconst a = 1;", false],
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

/** `token` → the media conditions and the declarations Tailwind builds for it. */
function built(token) {
  const out = { queries: [], decls: [] };
  const wanted = `.${token.replace(/[^\w-]/g, (c) => `\\${c}`)}`;
  postcss.parse(compiler.build([token])).walkRules((rule) => {
    if (rule.selector !== wanted) return;
    for (let node = rule.parent; node; node = node.parent) if (node.name === 'media') out.queries.push(node.params);
    rule.walkAtRules('media', (at) => out.queries.push(at.params));
    rule.walkDecls((decl) => { if (!decl.prop.startsWith('--')) out.decls.push([decl.prop, decl.value]); });
  });
  return out;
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
 * `not-phone:` after `lg:` and the container variants, so `not-phone:` beats `lg:` and `phone:` beats `@min-[…]:`, whatever
 * the class list says. A stacked `phone:@max-[…]:` is safe: the two can never both hold.
 */
function orderClashes(classList) {
  const tokens = classList.split(/\s+/).filter(Boolean);
  const setBy = (keep) => tokens.filter(keep).flatMap((token) => built(token).decls
    .flatMap(([prop, value]) => longhands(prop).map((p) => ({ token, p, value }))));
  const clashes = (mine, theirs) => mine.flatMap((a) => theirs
    .filter((b) => a.p === b.p && a.value !== b.value)
    .map((b) => `${a.token} beats ${b.token} (${a.p})`));
  return [
    ...clashes(setBy((t) => t.startsWith('not-phone:')), setBy((t) => /^(md|lg|xl|2xl):/.test(t))),
    ...clashes(setBy((t) => t.startsWith('phone:') && !t.includes(':@')), setBy((t) => /^@(min|max)-/.test(t))),
  ];
}

describe('the phone variants', () => {
  it('compile to the two queries in utils/phoneLayout.js', () => {
    expect(built('phone:hidden').queries).toEqual([PHONE_QUERY]);
    expect(built('not-phone:hidden').queries).toEqual([NOT_PHONE_QUERY]);
  });

  it('never leave one class list to be decided by the order Tailwind emits them in', () => {
    const found = sourceFiles().flatMap((file) => {
      const lists = readSource(readFileSync(file, 'utf8'), file.endsWith('.css')).classLists
        .filter((list) => /(^|\s)(not-)?phone:/.test(list));
      return lists.flatMap(orderClashes).map((clash) => `${relative(process.cwd(), file)}: ${clash}`);
    });
    expect(found).toEqual([]);
  });

  it.each([
    'text-[21px] not-phone:text-[25px] lg:text-[28px]',
    'grid-cols-3 phone:grid-cols-2 @min-[600px]:grid-cols-4',
    'phone:p-0 @min-[600px]:pl-4',
  ])('would catch %s', (classList) => {
    expect(orderClashes(classList)).not.toEqual([]);
  });

  it.each([
    'text-[25px] phone:text-[21px] lg:text-[28px]',
    'grid-cols-3 phone:@max-[600px]:grid-cols-2 @min-[600px]:grid-cols-4',
    'pl-8 phone:pl-3 @max-[480px]:pl-3',
  ])('passes %s', (classList) => {
    expect(orderClashes(classList)).toEqual([]);
  });
});
