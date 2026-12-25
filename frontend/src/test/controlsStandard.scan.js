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
const RADIUS_OK = /^(0|0px|4px|12px|16px|18px|999px|50%|var\(--r-[a-z-]+\)|inherit|initial|unset)$/;
const MIN_FONT_PX = 9;
/** Sizes of 18px and over are display type (headings, the brand lockup) and are not on the scale. */
const DISPLAY_FONT_PX = 18;
/** The type scale in px (C7: --fs-kicker 10 ... --fs-title 16, plus the 9px of the named fixed-fit sites). */
const FONT_SCALE_PX = [9, 10, 11, 12.5, 13, 14, 16];
/** The radius scale in px for a literal inline `borderRadius` (C7: --r-badge 4, --r-ctl 12, --r-card 16, --r-panel 18). */
const RADIUS_SCALE_PX = [4, 12, 16, 18];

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

/** px for a length written in px, rem or em (1rem = 1em = 16px: a component's own size is meant, not a relative one). */
function lengthPx(number, unit) {
  const n = Number.parseFloat(number);
  return unit === 'px' ? n : n * 16;
}

/**
 * Tailwind arbitrary text sizes under the display floor, e.g. `text-[13px]`, `text-[0.8rem]` or `text-[length:13px]`:
 * the scale has names now (`text-ctl`).
 */
function offScaleTailwindSizes(text) {
  let n = 0;
  for (const m of text.matchAll(/(?<![\w-])text-\[(?:length:)?(\d+(?:\.\d+)?|\.\d+)(px|rem|em)\]/g)) {
    if (lengthPx(m[1], m[2]) < DISPLAY_FONT_PX) n += 1;
  }
  return n;
}

/** Tailwind arbitrary radii in px, rem or em, e.g. `rounded-[10px]`, `rounded-t-[0.5rem]`: use `rounded-ctl` etc. */
function arbitraryPxRadii(text) {
  return [...text.matchAll(/(?<![\w-])rounded(?:-[trblsexy]{1,2})?-\[(?:length:)?\d+(?:\.\d+)?(?:px|rem|em)\]/g)].length;
}

/**
 * Tailwind's named radii that no remap puts on the scale: `rounded-xs` (2px), `rounded-3xl` and `rounded-4xl`, with or
 * without a side. Only a drawn data mark (a swatch, a bar) may carry xs, with a reason; md/lg/xl/2xl are remapped onto
 * the scale in index.css (U6).
 */
function namedOffScaleRadii(text) {
  return [...text.matchAll(/(?<![\w-])rounded(?:-[trblsexy]{1,2})?-(?:xs|3xl|4xl)(?![\w-])/g)].length;
}

/**
 * A hex colour: 6 or 8 digits, or 3 or 4 digits with at least one letter in them, so `#manage`, `#map/x` and a PR
 * number such as `#2251` read as plain text, not colour (a hash route or a number is never a 3-digit shorthand here).
 */
const HEX_COLOUR = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|(?=[0-9]*[a-fA-F])[0-9a-fA-F]{3,4})(?![\w-])/g;
/** A colour function: hex-free, so `color-mix(in oklch, ...)` (a keyword, no paren after it) is not one. */
const COLOUR_FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g;

/** Hex colours and colour functions in one string: Fell F2c, a colour is a token, not a literal. */
function colourLiterals(text) {
  return (text.match(HEX_COLOUR) || []).length + (text.match(COLOUR_FUNCTION) || []).length;
}

/** Tailwind's default palette: the colour families and the keyword colours it ships (this theme defines none of them). */
const TW_FAMILIES = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo'
  + '|violet|purple|fuchsia|pink|rose';
/** The utility prefixes that take a colour. */
const TW_COLOUR_PREFIXES = 'text|bg|border(?:-[trblxyse])?|ring|ring-offset|outline|fill|stroke|from|via|to|divide|'
  + 'decoration|accent|caret|shadow|placeholder|inset-ring|inset-shadow|drop-shadow|underline|bg-gradient-to-[a-z]+';
const TW_PALETTE_UTILITY = new RegExp(
  `(?<![\\w-])(?:[\\w-]+:)*!?-?(?:${TW_COLOUR_PREFIXES})-(?:(?:${TW_FAMILIES})-(?:50|100|200|300|400|500|600|700|800|900|950)|white|black)(?![\\w-])`,
  'g',
);

/** Default-palette colour utilities in a string (`text-red-400`, `bg-white`, `hover:border-indigo-500/40`). */
function paletteUtilities(text) {
  return (text.match(TW_PALETTE_UTILITY) || []).length;
}

/**
 * A 3 or 4 digit hex made only of digits (`#000`, `#333`, `#1234`). `HEX_COLOUR` leaves it out (a `#123` is a PR
 * number in prose), so it counts only where the position says "colour": a colour attribute or style prop, a Tailwind
 * arbitrary value, a stylesheet.
 */
const DIGIT_HEX = /#[0-9]{3,4}(?![\w-])/g;
/** SVG/JSX attributes whose value is a colour. */
const COLOUR_ATTRIBUTE = /^(?:fill|stroke|color|stop-?color|flood-?color|lighting-?color|bg-?color|text-?color)$/i;
/** Style-object keys (and Leaflet/canvas options) whose value is a colour: `color`, `fillColor`, `background`, `boxShadow`. */
const COLOUR_PROP_KEY = /(?:[cC]olor|^background|^border|^outline|^fill$|^stroke$|[sS]hadow)/;
/** Member names a canvas colour is assigned to: `ctx.fillStyle = '#000'`, `layer.color = 'red'`. */
const COLOUR_MEMBER = /(?:[cC]olor|Style|^fill|^stroke)$/;

/** `value` with strings dropped, `url(...)` dropped and each `var(--x, fallback)` reduced to its fallback text. */
function keepVarFallbacks(value) {
  let out = String(value).replace(/"[^"]*"|'[^']*'/g, ' ').replace(/url\([^)]*\)/g, ' ');
  let previous;
  do {
    previous = out;
    out = out.replace(/var\(\s*--[\w-]+\s*(?:,([^()]*))?\)/g, ' $1 ');
  } while (out !== previous);
  return out;
}

/** CSS named colours as whole words in a colour-position value (a `var(--x)` name is never read). */
function namedColourWords(value) {
  const words = keepVarFallbacks(value).toLowerCase().match(/[a-z]+/g) || [];
  return words.filter((w) => CSS_NAMED_COLOURS.has(w)).length;
}

/** Colour literals the shape-only `HEX_COLOUR` misses, in a value whose position says it is a colour. */
function colourPositionLiterals(value) {
  const text = String(value);
  return (text.match(DIGIT_HEX) || []).length + namedColourWords(text);
}

/**
 * Colours hidden in a Tailwind class string: a digit-only hex or a named colour inside an arbitrary value
 * (`bg-[#000]`, `text-[red]`, `[color:#333]`), and a named colour in a `var(--x, red)` fallback.
 */
function arbitraryColours(text) {
  let n = 0;
  for (const m of text.matchAll(/-\[([^\]\s[]+)\]/g)) n += (m[1].match(DIGIT_HEX) || []).length;
  for (const m of text.matchAll(/(?<![\w-])\[[\w-]+:([^\]\s[]+)\]/g)) n += (m[1].match(DIGIT_HEX) || []).length;
  const named = new RegExp(`(?<![\\w-])(?:[\\w-]+:)*!?-?(?:${TW_COLOUR_PREFIXES})-\\[(?:color:)?([a-zA-Z]+)\\]`, 'g');
  for (const m of text.matchAll(named)) if (CSS_NAMED_COLOURS.has(m[1].toLowerCase())) n += 1;
  for (const m of text.matchAll(/var\(\s*--[\w-]+\s*,\s*([a-zA-Z]+)\s*\)/g)) {
    if (CSS_NAMED_COLOURS.has(m[1].toLowerCase())) n += 1;
  }
  return n;
}

/** The utility classes the type rules forbid anywhere in `src` (Fell F1: Figtree only, no uppercase labels). */
const FORBIDDEN_CLASSES = [
  ['class-font-mono', 'font-mono'],
  ['class-font-serif', 'font-serif'],
  ['class-uppercase', 'uppercase'],
  ['class-italic', 'italic'],
];

/** Base utilities that mark a string of plain words as a class list (`flex uppercase`), never as a sentence. */
const BASE_UTILITIES = new Set([
  'flex', 'grid', 'block', 'inline', 'inline-block', 'inline-flex', 'hidden', 'relative', 'absolute', 'fixed',
  'sticky', 'truncate', 'underline', 'capitalize', 'lowercase', 'normal-case', 'contents', 'static',
]);

/** True when every token is made only of class characters (letters, digits, `-`, `:`, `[`, `]`, `/`, `.`, `!`). */
function allClassTokens(tokens) {
  return tokens.length > 0 && tokens.every((t) => /^[!\w:[\]/.-]+$/.test(t));
}

/** True when `token` is a Tailwind-looking class: it carries a variant, a value, a size or an arbitrary part. */
function looksLikeUtility(token) {
  return /[-:[\]/]/.test(token);
}

/**
 * Counts the forbidden type classes in one string. A string is a class list only when it is one of the forbidden
 * tokens on its own, or holds another utility-looking token beside it, so prose that merely says the word ("One
 * uppercase letter" in a password rule) is never a hit.
 */
function forbiddenClasses(text, counts) {
  const tokens = text.split(/\s+/).filter(Boolean);
  // `sm:uppercase` and `!font-mono` are the same class behind a variant or an important marker.
  const bare = tokens.map((t) => t.split(':').pop().replace(/^!/, ''));
  for (const [rule, name] of FORBIDDEN_CLASSES) {
    const hits = bare.filter((t) => t === name).length;
    if (hits === 0) continue;
    const isClassList = tokens.length === hits
      || tokens.some((t, i) => bare[i] !== name && looksLikeUtility(t))
      || (allClassTokens(tokens) && bare.some((t) => BASE_UTILITIES.has(t)));
    if (isClassList) bump(counts, rule, hits);
  }
}

/** Inline style keys the type rules forbid (Fell F1), with the value each may not take. */
const INLINE_TYPE_KEYS = {
  textTransform: /^\s*uppercase\s*$/i,
  fontVariant: /small-caps/i,
  fontVariantCaps: /small-caps|titling-caps|unicase/i,
  fontStyle: /^\s*(italic|oblique)/i,
  fontFamily: /(?<![-\w])(monospace|ui-monospace|serif|courier|plex|newsreader)(?![-\w])|\bmono\b/i,
};
const INLINE_TYPE_RULES = {
  textTransform: 'jsx-inline-uppercase',
  fontVariant: 'jsx-inline-small-caps',
  fontVariantCaps: 'jsx-inline-small-caps',
  fontStyle: 'jsx-inline-italic',
  fontFamily: 'jsx-inline-font-family',
};

/** Reads a literal value node as {px} / {text}; null when the value is not a plain literal (it is dynamic). */
function literalValue(node) {
  if (!node) return null;
  if (node.type === 'Literal' && (typeof node.value === 'string' || typeof node.value === 'number')) {
    return { value: node.value };
  }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return { value: node.quasis[0].value.cooked };
  }
  return null;
}

/** Every literal a property value can take: both branches of a ternary or logical expression, a template with no holes. */
function literalsOf(node) {
  if (!node) return [];
  if (node.type === 'ConditionalExpression') return [...literalsOf(node.consequent), ...literalsOf(node.alternate)];
  if (node.type === 'LogicalExpression') return [...literalsOf(node.left), ...literalsOf(node.right)];
  const lit = literalValue(node);
  return lit ? [lit] : [];
}

function pxValue(value) {
  if (typeof value === 'number') return value;
  const m = /^(\d+(?:\.\d+)?|\.\d+)(px|rem|em)?$/.exec(String(value).trim());
  return m ? lengthPx(m[1], m[2] || 'px') : null;
}

function inlineSizeIsOffScale(key, value) {
  const text = String(value).trim();
  if (/^(inherit|initial|unset|0)$/.test(text) || /^var\(--(fs|r)-[a-z-]+\)$/.test(text)) return false;
  if (key === 'borderRadius' && /^(50%|999px)$/.test(text)) return false;
  const px = pxValue(value);
  if (px === null) return true;
  if (key === 'fontSize') return !FONT_SCALE_PX.includes(px);
  return !RADIUS_SCALE_PX.includes(px) && px !== 0;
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

/** A JSX attribute's name as text (`stop-color`, `xlink:href`). */
function attributeName(attr) {
  const { name } = attr;
  return name.type === 'JSXNamespacedName' ? `${name.namespace.name}:${name.name.name}` : name.name;
}

/** The rules every string is read for, a whole literal and a template's cooked text alike. */
function checkStringRules(text, counts) {
  bump(counts, 'css-font-under-9', tinyTailwindSizes(text));
  bump(counts, 'jsx-font-off-scale', offScaleTailwindSizes(text));
  bump(counts, 'jsx-radius-off-token', arbitraryPxRadii(text));
  bump(counts, 'jsx-radius-named-off-scale', namedOffScaleRadii(text));
  forbiddenClasses(text, counts);
  bump(counts, 'colour-literal', colourLiterals(text) + arbitraryColours(text));
  bump(counts, 'tw-palette-colour', paletteUtilities(text));
  bump(counts, 'data-theme-selector', (text.match(/\[data-theme\b/g) || []).length);
  bump(counts, 'prefers-color-scheme', themeMediaHits(text));
}

/** A colour-position value: every literal it can take is read for the colours `HEX_COLOUR` misses. */
function checkColourValue(node, counts) {
  for (const lit of literalsOf(node)) bump(counts, 'colour-literal', colourPositionLiterals(lit.value));
}

function visitJsxText(node, counts, { ancestors, inButton }) {
  checkText(node.value, counts, { inButton, wholeNode: true, sole: isSoleChild(ancestors) });
}

function visitLiteral(node, counts, { ancestors, inButton }) {
  if (typeof node.value !== 'string') return;
  const parent = ancestors[ancestors.length - 1];
  const inContainer = parent?.type === 'JSXExpressionContainer';
  checkText(node.value, counts, {
    inButton: inButton && inContainer, wholeNode: true, sole: inContainer && isSoleChild(ancestors),
  });
  checkStringRules(node.value, counts);
}

function visitTemplateElement(node, counts) {
  const cooked = node.value.cooked ?? '';
  checkText(cooked, counts, { inButton: false, wholeNode: false, sole: false });
  checkStringRules(cooked, counts);
}

/** A style-object entry: the type rules, the colour position and the inline size scale, by key. */
function visitProperty(node, counts) {
  if (node.computed) return;
  const key = node.key.type === 'Identifier' ? node.key.name : node.key.value;
  if (INLINE_TYPE_KEYS[key]) {
    for (const lit of literalsOf(node.value)) {
      if (INLINE_TYPE_KEYS[key].test(String(lit.value))) bump(counts, INLINE_TYPE_RULES[key]);
    }
  }
  if (COLOUR_PROP_KEY.test(String(key))) checkColourValue(node.value, counts);
  if (key === 'fontSize' || key === 'borderRadius') {
    for (const lit of literalsOf(node.value)) {
      if (inlineSizeIsOffScale(key, lit.value)) bump(counts, 'jsx-inline-size');
    }
  }
}

function visitJsxAttribute(node, counts) {
  if (!COLOUR_ATTRIBUTE.test(attributeName(node))) return;
  const value = node.value?.type === 'JSXExpressionContainer' ? node.value.expression : node.value;
  checkColourValue(value, counts);
}

function visitAssignment(node, counts) {
  const { left } = node;
  if (left.type !== 'MemberExpression' || left.computed) return;
  if (COLOUR_MEMBER.test(left.property.name || '')) checkColourValue(node.right, counts);
}

function visitCall(node, counts) {
  const { callee } = node;
  if (callee.type !== 'MemberExpression' || callee.computed) return;
  if (callee.property.name === 'addColorStop' && node.arguments[1]) checkColourValue(node.arguments[1], counts);
}

function visitJsxOpening(node, counts) {
  if (elementName(node) !== 'CloseButton') return;
  const label = node.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'label');
  const text = label ? literalPrefix(label.value) : null;
  if (text !== null && !LABEL_PREFIXES.some((p) => text.startsWith(p))) bump(counts, 'close-label');
}

/** What is inspected, by node type; a node of any other type is only walked through. */
const VISITORS = new Map([
  ['JSXText', visitJsxText],
  ['Literal', visitLiteral],
  ['TemplateElement', visitTemplateElement],
  ['Property', visitProperty],
  ['JSXAttribute', visitJsxAttribute],
  ['AssignmentExpression', visitAssignment],
  ['CallExpression', visitCall],
  ['JSXOpeningElement', visitJsxOpening],
]);

function walk(node, ancestors, counts) {
  if (typeof node?.type !== 'string') return;
  const inButton = ancestors.some((a) => a.type === 'JSXElement' && elementName(a.openingElement) === 'button');
  VISITORS.get(node.type)?.(node, counts, { ancestors, inButton });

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

/**
 * The number written straight before the first `unit` in `value` ("1.5px", ".5rem"), or null. It reads each run of
 * digits and dots once, where one regex for number-then-unit retries from every digit of a long run.
 */
function numberBefore(value, unit) {
  for (const { 0: run, index } of value.matchAll(/[\d.]+/g)) {
    if (!value.startsWith(unit, index + run.length)) continue;
    const [whole, fraction] = ['', ...run.split('.')].slice(-2);
    // A run ending in a dot ("12.px") writes no number before the unit; of "1.2.3" only "2.3" does.
    if (fraction) return Number.parseFloat(run.includes('.') ? `${whole}.${fraction}` : fraction);
  }
  return null;
}

function pxOf(value) {
  const px = numberBefore(value, 'px');
  if (px !== null) return px;
  const rem = numberBefore(value, 'rem');
  return rem === null ? null : rem * 16;
}

/** `value` with every `var( ... )` group (balanced parentheses) replaced by a space; linear, no backtracking. */
function stripVarGroups(value) {
  let out = '';
  let i = 0;
  while (i < value.length) {
    if (value.startsWith('var(', i)) {
      let depth = 0;
      let j = i + 3;
      for (; j < value.length; j += 1) {
        if (value[j] === '(') depth += 1;
        else if (value[j] === ')' && --depth === 0) break;
      }
      out += ' ';
      i = j + 1;
    } else {
      out += value[i];
      i += 1;
    }
  }
  return out;
}

/** The px size of a font declaration's value, ignoring `var(--x, fallback)` groups; null when none is left. */
function fontPxOutsideVar(value) {
  const bare = stripVarGroups(value);
  return /calc\(|clamp\(|min\(|max\(/.test(bare) ? null : pxOf(bare);
}

/** The px fallbacks of `var(--x, 10.5px)` reads in a font declaration (the fallbacks are on the scale too). */
function fontVarFallbackPx(value) {
  const sizes = [];
  for (const m of value.matchAll(/var\(\s*--[\w-]+\s*,([^()]*)\)/g)) {
    const fallback = m[1].trim();
    const px = pxOf(fallback);
    if (px !== null && !/calc\(/.test(fallback)) sizes.push(px);
  }
  return sizes;
}

/** A font-family naming a monospace, a serif or a retired family (the stack is Figtree and the system sans only). */
const FORBIDDEN_FAMILY = /(?<![-\w])(?:monospace|ui-monospace|serif|courier(?: new)?|menlo|consolas|lucida console|ibm plex|plex|newsreader|georgia)(?![-\w])/i;

function isOffScalePx(px) {
  return px < DISPLAY_FONT_PX && !FONT_SCALE_PX.includes(px);
}

/** The CSS named colours (CSS Color 4) plus `grey`; `transparent`, `currentColor` and `inherit` are allowed and absent. */
const CSS_NAMED_COLOURS = new Set((
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood '
  + 'cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray '
  + 'darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen '
  + 'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue '
  + 'firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew '
  + 'hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan '
  + 'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray '
  + 'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue '
  + 'mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred '
  + 'midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid '
  + 'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple '
  + 'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue '
  + 'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white '
  + 'whitesmoke yellow yellowgreen'
).split(' '));

/** The properties whose value can be a colour (a custom property takes any value, so it counts too). */
const COLOUR_PROPERTY = /(?:color|background|border|outline|fill|stroke|shadow|decoration|^--|^mask|^filter$|^column-rule|^box-shadow$)/;

/**
 * The two ways a component could read the colour scheme behind the store's back (Fell F4b): the media query itself, and
 * a Tailwind `dark:` variant. The theme is `data-theme`, written by `utils/appearance.js` (the one allowlisted reader, with
 * the boot script in `index.html`, which is outside `src`); nothing else may branch on the system scheme.
 */
function themeMediaHits(text) {
  return (text.match(/prefers-color-scheme/g) || []).length + (text.match(/(?:^|[\s:'"`])dark:[!\w[-]/g) || []).length;
}

/** The light theme's one token block (Fell F4b): `:root[data-theme="light"] { ... }`, after `@theme static`. */
export const LIGHT_BLOCK_SELECTOR = ':root[data-theme="light"]';

/**
 * The night islands' ONE block (Fell F4b): the aurora banner and the Coming-up aurora lane stay dark on a light page, and so
 * does the map's pane while an aurora window is on screen. Its selector list is the whole sanction, so a test pins it
 * (`lightTokens.test.js`); a third island, or a wider scope, is a plan amendment and not an edit here.
 */
export const NIGHT_ISLAND_SELECTORS = [
  ':root[data-theme="light"] :is(.wf-aurora-card, .wf-aurora-strip, .nlc-a, .wf-lane[data-topic="AURORA"])',
  ':root[data-theme="light"] .wf-map-tab[data-map-surface="night"] .leaflet-pane',
  // The selection ring is portalled to the chrome root (MapCallout, MapPlacePanel), outside `.leaflet-pane`, yet is a map
  // mark drawn over the dark basemap: it takes the night values too, or its light-theme ink vanishes on an aurora window.
  ':root[data-theme="light"] .wf-map-tab[data-map-surface="night"] .wf-selmk',
  ':root[data-theme="light"] .wf-map-tab[data-map-surface="night"] .wf-selmk--panel',
];

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BLOCK_OPENERS = new RegExp(
  `(@theme(?:\\s+static)?)\\s*\\{|(${escapeRe(LIGHT_BLOCK_SELECTOR)})\\s*\\{|(${NIGHT_ISLAND_SELECTORS.map(escapeRe).join(',\\s*')})\\s*\\{`,
  'g',
);
/** `@theme` blocks only: what every stylesheet other than `index.css` may open (the light and island blocks are index.css's alone). */
const THEME_ONLY_OPENERS = /(@theme(?:\s+static)?)\s*\{/g;
/** What each block may declare: colour tokens, shadows, the basemap filters and `color-scheme`, and nothing else. */
const THEME_BLOCK_PROPERTY = /^(?:--color-[\w-]+|--shadow-[\w-]+|--basemap-[\w-]+|--opacity-[\w-]+|color-scheme)$/;

/**
 * Finds the named theme blocks: `@theme` and `@theme static` (where a token's colour is written once), the light block
 * and the night-island block (Fell F4b). Nothing else may hold a colour, and the last two may hold only
 * {@link THEME_BLOCK_PROPERTY}.
 *
 * @param {string} text the stylesheet
 * @returns {Array<{kind: 'theme'|'light'|'island', start: number, end: number, body: string}>}
 */
function themeBlocks(text, special = true) {
  const found = [];
  const open = new RegExp((special ? BLOCK_OPENERS : THEME_ONLY_OPENERS).source, 'g');
  for (let m = open.exec(text); m; m = open.exec(text)) {
    let depth = 1;
    let j = m.index + m[0].length;
    for (; j < text.length && depth > 0; j += 1) {
      if (text[j] === '{') depth += 1;
      else if (text[j] === '}') depth -= 1;
    }
    const kind = m[1] ? 'theme' : (m[2] ? 'light' : 'island');
    found.push({
      kind, start: m.index, end: j, body: text.slice(m.index + m[0].length, j - 1),
    });
    open.lastIndex = j;
  }
  return found;
}

/**
 * Blanks the named theme blocks (`@theme`, `@theme static`, the light block and the night-island block) with spaces and
 * returns the stylesheet outside them. A theme block is where a token's colour is written once; nothing else may hold one.
 */
function withoutThemeBlocks(text, special = true) {
  let out = '';
  let i = 0;
  for (const block of themeBlocks(text, special)) {
    out += text.slice(i, block.start) + ' '.repeat(block.end - block.start);
    i = block.end;
  }
  return out + text.slice(i);
}

/** The declarations in a light or island block that are not a colour token, a shadow, a basemap filter or `color-scheme`. */
function lightBlockViolations(text, special = true) {
  let n = 0;
  for (const block of themeBlocks(text, special)) {
    if (block.kind === 'theme') continue;
    if (/[{}]/.test(block.body)) n += 1;
    for (const m of block.body.matchAll(/(?<![-\w])([-\w]+)\s*:[^;{}]*;?/g)) {
      if (!THEME_BLOCK_PROPERTY.test(m[1])) n += 1;
    }
  }
  return n;
}

/** Strips CSS strings (a `content: "red"` is text) and `var(...)` groups (a token name such as `--color-coral`). */
function bareColourValue(value) {
  return keepVarFallbacks(value);
}

/** A hex colour in a stylesheet: every 3, 4, 6 or 8 digit run after `#` is a colour (an id selector is never one). */
const CSS_HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
function cssColourLiterals(text) {
  return (text.match(CSS_HEX) || []).length + (text.match(COLOUR_FUNCTION) || []).length;
}

/**
 * Counts colour violations in one stylesheet outside its named theme blocks: hex and colour functions, a named CSS
 * colour in a colour property, a default-palette utility in `@apply`, and a `--color-*` declaration (a token is
 * declared only inside `@theme` / `@theme static`).
 */
function scanCssColours(text, counts, special = true) {
  const outside = withoutThemeBlocks(text, special);
  // Fell F4b: the light and night-island blocks hold tokens only, and no rule outside them reads the theme.
  bump(counts, 'light-block-content', lightBlockViolations(text, special));
  bump(counts, 'data-theme-selector', (outside.match(/\[data-theme\b/g) || []).length);
  bump(counts, 'colour-literal', cssColourLiterals(bareColourValue(outside.replace(/@apply\s+[^;}]+/g, ' '))));
  for (const m of outside.matchAll(/@apply\s+([^;}]+)/g)) {
    bump(counts, 'colour-literal', colourLiterals(m[1]) + arbitraryColours(m[1]));
  }
  for (const m of outside.matchAll(/(?<![-\w])(--color-[\w-]+)\s*:/g)) bump(counts, 'colour-literal', m[1] ? 1 : 0);
  for (const m of outside.matchAll(/(?<![-\w])([a-z-]+)\s*:\s*([^;{}]+)/g)) {
    if (!COLOUR_PROPERTY.test(m[1])) continue;
    bump(counts, 'colour-literal', namedColourWords(m[2]));
  }
  for (const m of outside.matchAll(/@apply\s+([^;}]+)/g)) bump(counts, 'tw-palette-colour', paletteUtilities(m[1]));
}

/** The size rules, over every value `declaration` captures (`font-size`, or the `font` shorthand). */
function checkFontSizes(text, declaration, counts) {
  for (const m of text.matchAll(declaration)) {
    const size = pxOf(m[1]);
    if (size !== null && size < MIN_FONT_PX) bump(counts, 'css-font-under-9');
    const bare = fontPxOutsideVar(m[1]);
    if (bare !== null && isOffScalePx(bare)) bump(counts, 'css-font-off-scale');
    bump(counts, 'css-font-off-scale', fontVarFallbackPx(m[1]).filter(isOffScalePx).length);
    // 9px is on the scale only for the named fixed-fit sites; every site is listed and reasoned in the allowlist.
    if (/(?<![\d.])9px/.test(m[1])) bump(counts, 'css-font-9');
  }
}

/**
 * Counts CSS violations in one stylesheet: `font-size` (or `font:` shorthand) under 9px or off the type scale,
 * `border-radius` values off the token set, `@media (pointer: coarse)` blocks, and the Fell type rules
 * (`text-transform: uppercase`, and any read or definition of the deleted `--font-mono` / `--font-serif`).
 *
 * @param {string} css
 * @returns {Object<string, number>}
 */
export function scanCss(css, file = 'index.css') {
  const text = stripCssComments(css);
  const special = /(?:^|[\\/])index\.css$/.test(file);
  const counts = {};
  checkFontSizes(text, /(?<![-\w])font-size\s*:\s*([^;}]+)/g, counts);
  checkFontSizes(text, /(?<![-\w])font\s*:\s*([^;}]+)/g, counts);
  for (const m of text.matchAll(/(?<![-\w])border-radius\s*:\s*([^;}]+)/g)) {
    const parts = m[1].replace(/!important/g, '').match(/var\([^)]*\)|calc\([^)]*\)|[^\s/]+/g) || [];
    if (parts.some((p) => !RADIUS_OK.test(p))) bump(counts, 'css-radius-off-token');
  }
  for (const m of text.matchAll(/@apply\s+([^;}]+)/g)) bump(counts, 'css-radius-named-off-scale', namedOffScaleRadii(m[1]));
  bump(counts, 'css-text-transform-uppercase', (text.match(/(?<![-\w])text-transform\s*:\s*uppercase/g) || []).length);
  bump(counts, 'css-font-style-italic', (text.match(/(?<![-\w])font-style\s*:\s*(?:italic|oblique)/g) || []).length);
  bump(counts, 'css-small-caps', (text.match(/(?<![-\w])font-variant(?:-caps)?\s*:[^;}]*(?:small-caps|titling-caps|unicase)/g) || []).length);
  for (const m of text.matchAll(/(?<![-\w])font-family\s*:\s*([^;}]+)/g)) {
    if (FORBIDDEN_FAMILY.test(m[1])) bump(counts, 'css-font-family-forbidden');
  }
  for (const m of text.matchAll(/@apply\s+([^;}]+)/g)) {
    const forbidden = new Set(['uppercase', 'font-mono', 'font-serif', 'italic']);
    const hits = m[1].split(/\s+/).filter((t) => forbidden.has(t.split(':').pop().replace(/^!/, ''))).length;
    bump(counts, 'css-apply-type', hits);
  }
  bump(counts, 'css-font-mono-var', (text.match(/--font-(?:mono|serif)(?![\w-])/g) || []).length);
  scanCssColours(text, counts, special);
  bump(counts, 'prefers-color-scheme', (text.match(/prefers-color-scheme/g) || []).length);
  bump(counts, 'css-pointer-coarse', (text.replace(/not\s*\(\s*(?:any-)?pointer\s*:\s*coarse\s*\)/g, '').match(/@media[^{]*pointer\s*:\s*coarse/g) || []).length);
  return counts;
}

/**
 * The order of a phase label ("U3", "F2"): the U series (the controls standard, U1 to U6) comes first, the F series
 * (the Fell restyle) after it, so an `F3:` entry expires once CURRENT_PHASE is F3 or later and a `U6:` one once it is
 * F-anything. A lowercase letter after the number (F2c, F3a) is a sub-step and ranks as its number, so an `F3:` entry
 * fails at F3a. Null for a label that is neither.
 *
 * @param {string|number} phase "U6", "F2", "F3a", or a bare number (read as a U phase)
 * @returns {number|null}
 */
export function phaseRank(phase) {
  if (typeof phase === 'number') return phase;
  const m = /^([UF])(\d+)[a-z]?$/.exec(String(phase));
  if (!m) return null;
  return (m[1] === 'F' ? 1000 : 0) + Number(m[2]);
}

/**
 * What is wrong with one allowlist entry in itself: listed before (`seen` gathers the keys), without a reason, or
 * belonging to a phase that should have fixed it.
 */
function entryProblems(entry, seen, now) {
  const problems = [];
  const key = `${entry.file}::${entry.rule}`;
  if (seen.has(key)) problems.push(`${key}: listed twice in the allowlist.`);
  seen.add(key);
  if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
    problems.push(`${key}: the allowlist entry has no reason.`);
  }
  const phase = /^([UF]\d+[a-z]?):/.exec(entry.reason || '');
  if (phase && phaseRank(phase[1]) <= now) {
    problems.push(`${key}: reason "${entry.reason}" belongs to phase ${phase[1]}, which should have fixed it by now.`);
  }
  return problems;
}

/**
 * Compares found counts with the allowlist and returns the problems (empty when the tree matches it exactly).
 *
 * @param {Object<string, Object<string, number>>} found file -> rule -> count
 * @param {Array<{file: string, rule: string, count: number, reason: string}>} allowlist
 * @param {string|number} currentPhase the phase this change belongs to: "F2" (a bare number reads as a U phase)
 * @returns {string[]}
 */
export function compareToAllowlist(found, allowlist, currentPhase) {
  const problems = [];
  const seen = new Set();
  const now = phaseRank(currentPhase);
  if (now === null) throw new Error(`CURRENT_PHASE "${currentPhase}" is not a phase label (U6, F2, F3a ...).`);
  for (const entry of allowlist) problems.push(...entryProblems(entry, seen, now));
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
