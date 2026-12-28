/**
 * Reads the app's import graph to say which class names a module OUTSIDE the lazy map chunk can put on an element,
 * and reads a stylesheet rule's selector to say which classes an element must carry to match it. Together they are the
 * criterion for `src/map.css` (`mapCssBoundary.test.js`): every selector there needs a class that only the map's own
 * modules mention, or the rule would be missing for a reader who has not opened the map.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, resolve, extname, relative } from 'node:path';
import * as espree from 'espree';
import postcss from 'postcss';

const EXTENSIONS = ['.js', '.jsx', '.mjs'];

/** Resolves a relative import to a file on disk, or null when it is not a script (CSS, JSON, a package). */
function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  const candidates = [base, ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => resolve(base, `index${e}`))];
  const hit = candidates.find((c) => existsSync(c) && statSync(c).isFile());
  return hit && EXTENSIONS.includes(extname(hit)) ? hit : null;
}

/** Every node of an ESTree, depth first, with its parent. */
function walk(node, visit, parent = null) {
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit, parent));
    return;
  }
  if (!node || typeof node.type !== 'string') return;
  visit(node, parent);
  for (const [key, value] of Object.entries(node)) {
    if (key !== 'parent' && value && typeof value === 'object') walk(value, visit, node);
  }
}

/** The node types that pull in another module. */
const IMPORTS = /^(ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration|ImportExpression)$/;

/** Attributes whose text is never a class name. */
const NOT_CLASS_ATTRIBUTES = /^(data-testid|testid|testId|id|aria-.*|htmlFor|role)$/;

/**
 * Reads one module: its relative imports (static, re-export and `import()`) and the words of its strings. A template
 * or `+` literal that runs into an expression also yields a prefix (or suffix).
 */
export function readModule(file) {
  const ast = espree.parse(readFileSync(file, 'utf8'), {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
  });
  const imports = [];
  const words = new Set();
  const prefixes = new Set();
  const suffixes = new Set();
  const skipped = new Set();

  /** Adds the words of one string piece; `openStart`/`openEnd` say an expression touches that end. */
  const addText = (text, openStart, openEnd) => {
    // Anything that is not part of a name separates words, so a selector string (`'.wf-map-tab'`) is a mention too.
    const parts = text.split(/[^\w-]+/);
    parts.forEach((word, i) => {
      if (!word) return;
      const suffix = openStart && i === 0;
      const prefix = openEnd && i === parts.length - 1;
      if (prefix) prefixes.add(word);
      if (suffix) suffixes.add(word);
      // Always a word as well: in `wf-hday${today ? ' today' : ''}` the class is whole and the join adds another.
      words.add(word);
    });
  };

  /** Records one import (its specifier is not a string to read for class names). */
  const addImport = (node) => {
    if (typeof node.source?.value === 'string') imports.push(node.source.value);
    walk(node.source, (inner) => skipped.add(inner));
  };

  /** Records the words of a string or template literal, noting which ends an expression touches. */
  const addLiteral = (node, parent) => {
    if (node.type === 'TemplateLiteral') {
      node.quasis.forEach((quasi, i) => addText(quasi.value.cooked ?? '', i > 0, i < node.quasis.length - 1));
    } else if (node.type === 'Literal' && typeof node.value === 'string') {
      const joined = parent?.type === 'BinaryExpression' && parent.operator === '+';
      addText(node.value, joined && parent.right === node, joined && parent.left === node);
    }
  };

  walk(ast, (node, parent) => {
    if (node.type === 'JSXAttribute' && NOT_CLASS_ATTRIBUTES.test(node.name?.name ?? '')) {
      walk(node.value, (inner) => skipped.add(inner));
    } else if (!skipped.has(node)) {
      if (IMPORTS.test(node.type)) addImport(node);
      else addLiteral(node, parent);
    }
  });
  return { imports, words, prefixes, suffixes };
}

/**
 * Every module reachable from `entry` by static or lazy imports without passing through a module in `stopAt`, with
 * what {@link readModule} found in each.
 */
export function moduleGraph(entry, stopAt = []) {
  const stop = new Set(stopAt.map((s) => resolve(s)));
  const found = new Map();
  const queue = [resolve(entry)];
  while (queue.length) {
    const file = queue.pop();
    if (found.has(file) || stop.has(file)) continue;
    const info = readModule(file);
    found.set(file, info);
    for (const spec of info.imports) {
      const next = resolveImport(file, spec);
      if (next) queue.push(next);
    }
  }
  return found;
}

/** The first module of `graph` that can put `className` on an element, or null. */
export function mentionedBy(graph, className) {
  for (const [file, info] of graph) {
    if (info.words.has(className)) return file;
    // A prefix or suffix counts only when it ends (starts) on a join, so `w-` in `w-${n}` cannot claim `wf-…`.
    for (const prefix of info.prefixes) {
      if (/[-_]$/.test(prefix) && className.startsWith(prefix)) return file;
    }
    for (const suffix of info.suffixes) {
      // A suffix claims a class only when the stem it would be joined to is a name the graph also knows.
      if (/^[-_]/.test(suffix) && className.endsWith(suffix)) {
        const stem = className.slice(0, -suffix.length);
        if ([...graph.values()].some((other) => other.words.has(stem))) return file;
      }
    }
  }
  return null;
}

/**
 * Whether `className` belongs to the map alone: some module of the whole app can put it on an element (or Leaflet
 * does, for its own `leaflet-` classes) and none outside the lazy map chunk can. A class nothing mentions is not map
 * only: it may be built from parts this reading cannot see, so its rules stay in the entry.
 */
export function isMapOnly(app, outsideMap, className) {
  const exists = className.startsWith('leaflet-') || mentionedBy(app, className) !== null;
  return exists && mentionedBy(outsideMap, className) === null;
}

/** Splits `text` at commas that are outside every bracket. */
export function splitTopLevel(text) {
  const out = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '(' || c === '[') depth += 1;
    else if (c === ')' || c === ']') depth -= 1;
    else if (c === ',' && depth === 0) {
      out.push(text.slice(last, i));
      last = i + 1;
    }
  }
  out.push(text.slice(last));
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * The classes an element (or its ancestors, siblings or descendants) must carry for `selector` to match: every class
 * outside `:not()`, and for `:is()`/`:where()`/`:has()` with alternatives only those common to every alternative.
 *
 * @returns {string[]} class names
 */
export function requiredClasses(selector) {
  const required = [];
  let rest = '';
  let i = 0;
  while (i < selector.length) {
    const attributeEnd = selector[i] === '[' ? selector.indexOf(']', i + 1) : -1;
    const call = /^:(not|is|where|has)\(/.exec(selector.slice(i));
    if (attributeEnd !== -1) {
      // An attribute selector's value may hold a dot, which is not a class.
      rest += ' ';
      i = attributeEnd + 1;
    } else if (call) {
      const start = i + call[0].length;
      const end = closingParen(selector, start);
      if (call[1] !== 'not') required.push(...sharedClasses(selector.slice(start, end - 1)));
      rest += ' ';
      i = end;
    } else {
      rest += selector[i];
      i += 1;
    }
  }
  for (const [, name] of rest.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) required.push(name);
  return required;
}

/** The index just past the `)` that closes the parenthesis opened before `start` (the string's end if none does). */
function closingParen(selector, start) {
  let depth = 1;
  let j = start;
  while (j < selector.length && depth > 0) {
    if (selector[j] === '(') depth += 1;
    else if (selector[j] === ')') depth -= 1;
    j += 1;
  }
  return j;
}

/** The classes every alternative of a selector list requires. */
function sharedClasses(list) {
  const [first, ...others] = splitTopLevel(list).map(requiredClasses);
  return others.reduce((all, one) => all.filter((c) => one.includes(c)), first);
}

/** Every selector of every style rule in `text`, keyframe steps aside. */
export function selectorsOf(text) {
  const out = [];
  postcss.parse(text).walkRules((rule) => {
    if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
    out.push(...splitTopLevel(rule.selector));
  });
  return out;
}

/** Why `selector` may not live in a sheet that loads with a chunk (`app` with it, `outside` without), or null. */
export function chunkSheetOffence(app, outside, selector) {
  const classes = requiredClasses(selector);
  if (classes.some((c) => isMapOnly(app, outside, c))) return null;
  const used = classes
    .map((c) => [c, mentionedBy(outside, c)])
    .filter(([, file]) => file)
    .map(([c, file]) => `.${c} is used by ${relative(process.cwd(), file)}`);
  return `${selector}: ${used.join('; ') || 'no module mentions any class it needs'}`;
}
