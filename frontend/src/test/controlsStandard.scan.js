// The scanners behind controlsStandard.test.js (docs/engineering/ui-controls-plan.md §3 and §10). Pure functions: a
// source string in, a map of rule id -> found count out. Kept apart from the test so the scanners themselves are unit
// tested (controlsStandard.scan.test.js): comments are never seen, decoded entities are, `2×` is not a close.
import * as espree from 'espree';

export const CLOSE_GLYPHS = ['✕', '✖'];
export const DISCLOSURE_GLYPHS = ['▾', '▴', '▸', '◂', '▲', '▼', '◀', '▶'];
export const ARROW_GLYPH = '→';
export const CLOSE_TEXTS = ['Close', 'Close · Esc', 'Dismiss'];
export const LABEL_PREFIXES = ['Close ', 'Dismiss '];

/** The radius values the standard allows (C7). */
const RADIUS_OK = /^(0|0px|4px|9px|12px|999px|50%|var\(--r-[a-z-]+\)|inherit|initial|unset)$/;
const MIN_FONT_PX = 9;

function bump(counts, rule, by = 1) {
  if (by > 0) counts[rule] = (counts[rule] || 0) + by;
}

function occurrences(text, glyphs) {
  let n = 0;
  for (const ch of text) if (glyphs.includes(ch)) n += 1;
  return n;
}

/** Tailwind arbitrary text sizes below the floor, e.g. `text-[8px]`. */
function tinyTailwindSizes(text) {
  let n = 0;
  for (const m of text.matchAll(/(?<![\w-])text-\[(\d+(?:\.\d+)?|\.\d+)px\]/g)) {
    if (Number.parseFloat(m[1]) < MIN_FONT_PX) n += 1;
  }
  return n;
}

/**
 * True when the node is the only thing inside its element ({@code <span>×</span>} or {@code <span>{'×'}</span>}):
 * the shape of a close mark. {@code {a}×{b}} and {@code 3× cost} are multiplication and never match.
 */
function isSoleChild(ancestors) {
  const parent = ancestors[ancestors.length - 1];
  const element = parent && parent.type === 'JSXExpressionContainer' ? ancestors[ancestors.length - 2] : parent;
  if (!element || element.type !== 'JSXElement') return false;
  const meaningful = element.children.filter((c) => !(c.type === 'JSXText' && c.value.trim() === ''));
  return meaningful.length === 1;
}

function checkText(text, counts, { inButton, wholeNode, sole }) {
  const trimmed = text.trim();
  bump(counts, 'close-glyph', occurrences(text, CLOSE_GLYPHS));
  if (wholeNode && sole && trimmed === '×') bump(counts, 'close-glyph');
  bump(counts, 'disclosure-glyph', occurrences(text, DISCLOSURE_GLYPHS));
  bump(counts, 'arrow-go', occurrences(text, [ARROW_GLYPH]));
  if (inButton && wholeNode && CLOSE_TEXTS.includes(trimmed)) bump(counts, 'close-text');
}

function elementName(openingElement) {
  const { name } = openingElement;
  return name && name.type === 'JSXIdentifier' ? name.name : null;
}

function literalPrefix(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'JSXExpressionContainer') return literalPrefix(node.expression);
  if (node.type === 'TemplateLiteral') return node.quasis[0].value.cooked;
  return null;
}

function walk(node, ancestors, counts) {
  if (!node || typeof node.type !== 'string') return;
  const parent = ancestors[ancestors.length - 1];
  const inButton = ancestors.some((a) => a.type === 'JSXElement' && elementName(a.openingElement) === 'button');

  if (node.type === 'JSXText') {
    checkText(node.value, counts, { inButton, wholeNode: true, sole: isSoleChild(ancestors) });
  } else if (node.type === 'Literal' && typeof node.value === 'string') {
    const inContainer = parent && parent.type === 'JSXExpressionContainer';
    checkText(node.value, counts, {
      inButton: inButton && inContainer, wholeNode: true, sole: inContainer && isSoleChild(ancestors),
    });
    bump(counts, 'css-font-under-9', tinyTailwindSizes(node.value));
  } else if (node.type === 'TemplateElement') {
    const cooked = node.value.cooked ?? '';
    checkText(cooked, counts, { inButton: false, wholeNode: false, sole: false });
    bump(counts, 'css-font-under-9', tinyTailwindSizes(cooked));
  } else if (node.type === 'JSXOpeningElement' && elementName(node) === 'CloseButton') {
    const label = node.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'label');
    const text = label ? literalPrefix(label.value) : null;
    if (text !== null && !LABEL_PREFIXES.some((p) => text.startsWith(p))) bump(counts, 'close-label');
  }

  const next = [...ancestors, node];
  for (const key of Object.keys(node)) {
    if (key === 'parent') continue;
    const child = node[key];
    if (Array.isArray(child)) child.forEach((c) => walk(c, next, counts));
    else if (child && typeof child === 'object') walk(child, next, counts);
  }
}

/**
 * Counts the standard's violations in one JS/JSX source. Only JSXText, string literals and template-literal cooked
 * text are inspected, so comments are never seen and an entity such as `&#10005;` is seen decoded.
 *
 * @param {string} source
 * @returns {Object<string, number>} rule id -> found count (only rules with a hit)
 */
export function scanJs(source) {
  const ast = espree.parse(source, {
    ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true },
  });
  const counts = {};
  walk(ast, [], counts);
  return counts;
}

/** Strips CSS block comments (safe in CSS: they do not nest and strings rarely hold one). */
export function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function pxOf(value) {
  const px = /(\d+(?:\.\d+)?|\.\d+)px/.exec(value);
  if (px) return Number.parseFloat(px[1]);
  const rem = /(\d+(?:\.\d+)?|\.\d+)rem/.exec(value);
  return rem ? Number.parseFloat(rem[1]) * 16 : null;
}

/**
 * Counts CSS violations in one stylesheet: `font-size` (or `font:` shorthand) under 9px, `border-radius` values off
 * the token set, and `@media (pointer: coarse)` blocks.
 *
 * @param {string} css
 * @returns {Object<string, number>}
 */
export function scanCss(css) {
  const text = stripCssComments(css);
  const counts = {};
  for (const m of text.matchAll(/(?<![-\w])font-size\s*:\s*([^;}]+)/g)) {
    const size = pxOf(m[1]);
    if (size !== null && size < MIN_FONT_PX) bump(counts, 'css-font-under-9');
  }
  for (const m of text.matchAll(/(?<![-\w])font\s*:\s*([^;}]+)/g)) {
    const size = pxOf(m[1]);
    if (size !== null && size < MIN_FONT_PX) bump(counts, 'css-font-under-9');
  }
  for (const m of text.matchAll(/(?<![-\w])border-radius\s*:\s*([^;}]+)/g)) {
    const parts = m[1].replace(/!important/g, '').match(/var\([^)]*\)|calc\([^)]*\)|[^\s/]+/g) || [];
    if (parts.some((p) => !RADIUS_OK.test(p))) bump(counts, 'css-radius-off-token');
  }
  bump(counts, 'css-pointer-coarse', (text.replace(/not\s*\(\s*(?:any-)?pointer\s*:\s*coarse\s*\)/g, '').match(/@media[^{]*pointer\s*:\s*coarse/g) || []).length);
  return counts;
}

/**
 * Compares found counts with the allowlist and returns the problems (empty when the tree matches it exactly).
 *
 * @param {Object<string, Object<string, number>>} found file -> rule -> count
 * @param {Array<{file: string, rule: string, count: number, reason: string}>} allowlist
 * @param {number} currentPhase the number in CURRENT_PHASE ("U1" -> 1)
 * @returns {string[]}
 */
export function compareToAllowlist(found, allowlist, currentPhase) {
  const problems = [];
  const seen = new Set();
  for (const entry of allowlist) {
    const key = `${entry.file}::${entry.rule}`;
    if (seen.has(key)) problems.push(`${key}: listed twice in the allowlist.`);
    seen.add(key);
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      problems.push(`${key}: the allowlist entry has no reason.`);
    }
    const phase = /^U(\d+):/.exec(entry.reason || '');
    if (phase && Number(phase[1]) <= currentPhase) {
      problems.push(`${key}: reason "${entry.reason}" belongs to phase U${phase[1]}, which should have fixed it by now.`);
    }
  }
  const allowed = new Map(allowlist.map((e) => [`${e.file}::${e.rule}`, e.count]));
  const keys = new Set(allowed.keys());
  for (const [file, rules] of Object.entries(found)) {
    for (const rule of Object.keys(rules)) keys.add(`${file}::${rule}`);
  }
  for (const key of [...keys].sort((a, b) => a.localeCompare(b))) {
    const [file, rule] = key.split('::');
    const have = found[file]?.[rule] ?? 0;
    const allow = allowed.get(key) ?? 0;
    if (have > allow) {
      problems.push(`${file} [${rule}]: found ${have}, allowed ${allow}. A new violation of the controls standard `
        + '(screen-spec.md §3 Controls): use the shared primitive instead, or add a reasoned allowlist entry.');
    } else if (have < allow) {
      problems.push(`${file} [${rule}]: found ${have}, allowed ${allow}. The count fell: lower the entry in `
        + 'controlsStandard.allowlist.js (remove it at 0) so the list shrinks with the fix.');
    }
  }
  return problems;
}
