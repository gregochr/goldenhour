import {
  describe, it, expect, beforeAll,
} from 'vitest';
import { readdirSync } from 'node:fs';
import { SETTINGS_FOLDER, SETTINGS_SOURCES } from './settingsSources.js';
import { REGISTER_FOLDER, REGISTER_SOURCES } from './registerSources.js';
import {
  compileAppCss, declarationsIn, onlyBlock, pathOf, read, skipBraces, skipQuoted, skipTemplate,
} from './focusRuleKit.js';
import { readAppCss } from './appCss.js';

// Relative to src/ — the containers useDialogFocus focuses programmatically; no indicator wanted.
// The two that currently HAVE an outline utility to exempt — useDialogFocus's other consumer,
// RegionsJump.jsx, has none, so it is not a third exemption, just not a call site at all (yet).
const EXEMPT_FILES = [
  'components/shared/Modal.jsx',
  'components/BottomSheet.jsx',
];

/**
 * An `outline-none`/`outline-hidden` utility under `focus:` or `focus-visible:` — deliberately NOT
 * a bare, unprefixed `outline-none` (`PlanErrorBoundary`'s programmatically-focused heading has one
 * with no ring or border-colour utility beside it at all: a different, unconditional "never show an
 * outline" declaration, not this task's "no outline standing in for the ring on focus" shape, and
 * outside the `focus:outline-none` grep this task named).
 */
const OUTLINE_UTILITY = /^focus(-visible)?:outline-(none|hidden)$/;
/** A focus ring or focus-time border-colour utility — the shape all 28 sites share. */
const RING_OR_FOCUS_BORDER = /^focus(-visible)?:(ring-|border-)/;

/**
 * `source` with every `//` line comment and `/* … *\/` block comment blanked to spaces — length and
 * every offset unchanged, so a later `match.index`-based slice still lines up — while a quoted
 * string's or a template literal's own text is copied through untouched: a `//`/`/*` inside one is
 * data, never a comment. Only a template's `${…}` interpolations are scanned as code (recursively,
 * so a comment nested two templates deep is still found); the string skip reuses `skipQuoted` as-is.
 *
 * <p>Must run before `classNameAttributeValues` and `classVariableDefinitions` look for their
 * anchors, or two things break — both found by adversarial review, neither hypothetical. A comment
 * merely narrating old `className="...focus:outline-none..."` example syntax reads as a real call
 * site (the anchor regexes have no idea a comment is not code). And the sharper failure: a comment's
 * own apostrophe, nested inside a template literal's `${…}` — the exact shape at
 * the since-deleted `ModelTestView`'s row-selection ternary, which carried a `//` comment there — is
 * misread by `skipQuoted` as *opening* a string, which then hunts for the next quote, swallows past
 * the real one, and desyncs the whole walk (`unterminated string`), failing every test in this
 * file's first `describe` at once. Reproduced by changing four characters of that real file's prose
 * ("gave no sign" → "didn't give a sign"); the fixture tests below pin the same shape directly.
 */
function blankComments(source) {
  const chars = [...source];
  const blank = (from, to) => { for (let k = from; k < to; k += 1) if (chars[k] !== '\n') chars[k] = ' '; };
  // 'code': a `//`/`/*` here is a real comment, a backtick opens a template. 'template': we are
  // inside a template literal's own text, where only `${` (push 'code') and the closing backtick
  // (pop) matter. Brace-depth is tracked only while nested inside a `${…}` (stack.length > 1) — that
  // is the one place a `}` must pop back to 'template' rather than just being ordinary code.
  const stack = ['code'];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (stack.at(-1) === 'template') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') { stack.pop(); i += 1; continue; }
      if (ch === '$' && source[i + 1] === '{') { stack.push('code'); i += 2; continue; }
      i += 1;
      continue;
    }
    if (ch === '"' || ch === '\'') { i = skipQuoted(source, i) + 1; continue; }
    if (ch === '`') { stack.push('template'); i += 1; continue; }
    if (stack.length > 1 && ch === '{') { stack.push('code'); i += 1; continue; }
    if (stack.length > 1 && ch === '}') { stack.pop(); i += 1; continue; }
    if (ch === '/' && source[i + 1] === '/') {
      const start = i;
      while (i < source.length && source[i] !== '\n') i += 1;
      blank(start, i);
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const start = i;
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i = Math.min(i + 2, source.length);
      blank(start, i);
      continue;
    }
    i += 1;
  }
  return chars.join('');
}

/**
 * The value of every `className=` attribute in a source file: a quoted string, or a `{…}`
 * expression walked with the strings and template literals inside it — a ternary inside a template
 * is how e.g. `RegisterPage` picks a red error border. `blankComments` runs first, so a comment
 * cannot fabricate an anchor or crash the walk (see its own docstring).
 */
function classNameAttributeValues(rawSource) {
  const source = blankComments(rawSource);
  const values = [];
  for (const match of source.matchAll(/\bclassName=/g)) {
    const start = match.index + match[0].length;
    if (source[start] === '"' || source[start] === '\'') {
      values.push(source.slice(start + 1, skipQuoted(source, start)));
    } else if (source[start] === '{') {
      values.push(source.slice(start + 1, skipBraces(source, start)));
    }
  }
  return values;
}

/**
 * The value of every `const someClass = '…'`/`` `…` `` class-list definition in a source file —
 * six of the 28 sites (`UserManagementView`, `RegionManagementView`, `LocationManagementView`) build
 * their class list once, as `inputClass`/`selectClass`/`inlineInputClass`/`inlineSelectClass`, and
 * apply it at several `className={inputClass}` call sites, where the JSX attribute itself carries
 * only the bare identifier, never the class text — `classNameAttributeValues` alone would miss all
 * six. Anchored on `const <name>Class = `, the naming convention every such definition in this
 * codebase already follows, rather than walking every quote in the file: a bare quote-walk would
 * also open on an apostrophe inside ordinary JSX text or a comment and misread the rest of the file.
 * `blankComments` runs first for the same reason `classNameAttributeValues` needs it.
 */
function classVariableDefinitions(rawSource) {
  const source = blankComments(rawSource);
  const values = [];
  for (const match of source.matchAll(/\bconst\s+\w*[Cc]lass\s*=\s*/g)) {
    const start = match.index + match[0].length;
    if (source[start] === '"' || source[start] === '\'') {
      values.push(source.slice(start + 1, skipQuoted(source, start)));
    } else if (source[start] === '`') {
      values.push(source.slice(start + 1, skipTemplate(source, start)));
    }
  }
  return values;
}

const classListsIn = (source) => [...classNameAttributeValues(source), ...classVariableDefinitions(source)];

describe('blankComments — a comment cannot fabricate a call site or crash the walk', () => {
  // The real shape in the since-deleted ModelTestView: a `//` comment sits between a ternary's operator
  // and its first operand, inside a template literal's `${…}` interpolation. Adversarial review
  // reproduced a crash here by changing four characters of that file's actual prose — this pins the
  // same shape directly, as a standalone fixture, rather than depending on that file's wording never
  // changing again.
  const NESTED_COMMENT_TERNARY = [
    'function Row({ selected, id }) {',
    '  return (',
    '    <div',
    '      className={`w-full text-left px-3 py-2 rounded text-sm transition-colors ${',
    '        selected === id',
    '          // the picker didn\'t give a sign of what was selected',
    "          ? 'bg-on/20 border border-on text-ink'",
    "          : 'hover:bg-chip text-ink-2'",
    '      }`}',
    '    />',
    '  );',
    '}',
  ].join('\n');

  it('does not throw on a // comment, apostrophe included, nested inside a template\'s ${…}', () => {
    expect(() => classNameAttributeValues(NESTED_COMMENT_TERNARY)).not.toThrow();
  });

  it('still finds the real ternary strings either side of that comment, and nothing from the comment itself', () => {
    const [value] = classNameAttributeValues(NESTED_COMMENT_TERNARY);
    expect(value).toContain('bg-on/20');
    expect(value).toContain('hover:bg-chip');
    expect(value).not.toContain('picker');
  });

  it('does not let a comment merely narrating old className syntax read as a real call site', () => {
    const source = [
      'function Old() {',
      '  // Before this fix: <input className="w-full focus:outline-none focus:ring-1 focus:ring-focus" />',
      '  return <input className="w-full focus:outline-hidden focus:ring-1 focus:ring-focus" />;',
      '}',
    ].join('\n');
    const values = classNameAttributeValues(source);
    expect(values).toEqual(['w-full focus:outline-hidden focus:ring-1 focus:ring-focus']);
  });

  it('does not let a /* */ comment narrating an old const class definition read as a real one either', () => {
    const source = [
      'function Old() {',
      "  /* const inputClass = 'focus:outline-none focus:ring-1'; */",
      "  const inputClass = 'focus:outline-hidden focus:ring-1';",
      '  return <input className={inputClass} />;',
      '}',
    ].join('\n');
    expect(classVariableDefinitions(source)).toEqual(['focus:outline-hidden focus:ring-1']);
  });

  it('leaves ordinary code, strings and templates with no comment completely unchanged, and blanks a trailing comment to spaces of the same length', () => {
    const code = 'const x = `a ${1 + 2} b`; const y = "it\'s fine";';
    const comment = ' // trailing note';
    const source = `${code}${comment}\nconst z = 1;`;
    const blanked = blankComments(source);
    expect(blanked.length).toBe(source.length);
    expect(blanked).toBe(`${code}${' '.repeat(comment.length)}\nconst z = 1;`);
    // The code itself — including the apostrophe inside a real string, and the template's own
    // interpolation — is byte-for-byte untouched.
    expect(blanked.startsWith(code)).toBe(true);
  });
});

describe('form-field focus outlines — their call sites', () => {
  let files;
  let sites;

  beforeAll(() => {
    const srcRoot = pathOf('../');
    files = readdirSync(srcRoot, { recursive: true })
      .filter((file) => /\.jsx?$/.test(file) && !file.split(/[\\/]/).includes('test'));
    sites = files.flatMap((file) => classListsIn(read(`../${file}`))
      .map((text) => ({ file, text, classes: text.split(/[\s'"`{}]+/).filter(Boolean) }))
      .filter(({ classes }) => classes.some((c) => OUTLINE_UTILITY.test(c))));
  });

  it('finds every focus:outline-(none|hidden) a line-by-line search finds', () => {
    // A walk that found nothing would pass every test below vacuously. `blankComments` first, same
    // as the two extractors above, so a comment like the since-deleted ModelTestView's — which named
    // `focus:outline-none` only in prose, inside a comment explaining why a *different* fix was needed
    // there — is correctly
    // excluded regardless of where on its line the comment starts, not just a leading `// `.
    const sameLine = files.flatMap((file) => blankComments(read(`../${file}`)).split('\n'))
      .filter((line) => /\bfocus(-visible)?:outline-(none|hidden)\b/.test(line));
    expect(sameLine.length).toBeGreaterThan(0);
    expect(sites.length).toBeGreaterThanOrEqual(sameLine.length);
  });

  it('leaves focus:outline-none only on the two dialog roots useDialogFocus focuses programmatically', () => {
    const usingOutlineNone = sites
      .filter(({ classes }) => classes.some((c) => /^focus(-visible)?:outline-none$/.test(c)))
      .map(({ file }) => file);
    expect(new Set(usingOutlineNone)).toEqual(new Set(EXEMPT_FILES));
  });

  it('the two exempt dialog roots are still there and still use focus:outline-none', () => {
    // If one of these ever moves to outline-hidden (or is deleted), the exemption list above is
    // stale and this names exactly which of the two changed.
    for (const file of EXEMPT_FILES) {
      const classes = classListsIn(read(`../${file}`)).flatMap((text) => text.split(/[\s'"`{}]+/));
      expect(classes, file).toContain('focus:outline-none');
    }
  });

  it('every site pairing a focus ring or focus border-colour with an outline uses outline-hidden, on focus: not focus-visible:', () => {
    const formFieldSites = sites.filter(({ file }) => !EXEMPT_FILES.includes(file))
      .filter(({ classes }) => classes.some((c) => RING_OR_FOCUS_BORDER.test(c)));

    expect(formFieldSites.length).toBeGreaterThan(0);

    const offending = formFieldSites
      .map(({ file, classes }) => ({
        file,
        outlineUtilities: classes.filter((c) => OUTLINE_UTILITY.test(c)),
      }))
      .filter(({ outlineUtilities }) => !(outlineUtilities.length === 1 && outlineUtilities[0] === 'focus:outline-hidden'));
    expect(offending).toEqual([]);
  });

  it('reaches every component this task named', () => {
    // Not a count (a field added or removed shifts it) — a presence check per file, so a rebase
    // that silently drops one of the eleven edited files fails here by name.
    //
    // ⚠️ `ChangePasswordPage`, `LoginPage` and `RegisterPage` are no longer on this list, on
    // purpose: their inputs moved to the shared `.field` class (login-registration-plan.md §2 #9),
    // so the `focus:outline-hidden` that used to sit in each file's className now lives in ONE
    // place, `.field`'s @apply in index.css — pinned below, in the `.field` test, so the fix
    // follows every input that adopts the class instead of being repeated per file.
    // ⚠️ `MapView.jsx` left the list at overlay convergence C5: its only `focus:outline-hidden` was the
    // retired overlay drawer's drive-time select.
    // ⚠️ `UserSettingsModal` left the list for the same reason at R4c: its postcode input is the
    // modal's only text input, and it now takes `.field`.
    // ⚠️ `LocationManagementView.jsx` left the list at Data tabs P6: its inline editor's own class lists went with the
    // inline editor, and the panel's forms take `inputClass` / `selectClass` from `userFormClasses.js` (listed below).
    const expectedFiles = [
      'components/AuroraSimulateModal.jsx',
      'components/users/userFormClasses.js',
    ];
    const filesWithOutlineHidden = new Set(
      sites.filter(({ classes }) => classes.includes('focus:outline-hidden')).map(({ file }) => file),
    );
    for (const file of expectedFiles) {
      expect(filesWithOutlineHidden, file).toContain(file);
    }
  });
});

describe('the shared .field class carries the forced-colours-safe outline', () => {
  // The auth inputs reach `focus:outline-hidden` through `.field` (an @apply), which the className
  // scan above cannot see. `outline-none` here would put the 28-site defect back for every auth
  // input at once, so the class's own definition is pinned as text.
  it('.field applies focus:outline-hidden and focus:ring-1, never outline-none', () => {
    const css = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
    const start = css.indexOf('.field {');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));

    expect(block).toMatch(/(^|\s)focus:outline-hidden(\s|;)/);
    expect(block).toMatch(/(^|\s)focus:ring-1(\s|;)/);
    expect(block).not.toMatch(/outline-none/);
  });

  it('no auth page, shared auth component or the Settings dialog carries a per-file outline utility any more', () => {
    expect(SETTINGS_FOLDER.length).toBeGreaterThan(0);
    expect(REGISTER_FOLDER.length).toBeGreaterThan(0);
    ['../components/LoginPage.jsx', ...REGISTER_SOURCES, '../components/ChangePasswordPage.jsx',
      '../components/auth/PasswordInput.jsx', ...SETTINGS_SOURCES].forEach((file) => {
      expect(read(file), file).not.toMatch(/outline-(none|hidden)/);
    });
  });
});

describe('PlanErrorBoundary.jsx — the one deliberately un-fixed outline-none', () => {
  // Adversarial review found a real landmine here: `outline-hidden`'s forced-colours branch is
  // scoped to `:focus` only by its `focus:`/`focus-visible:` prefix, so swapping this file's BARE
  // `outline-none` to bare `outline-hidden` — the mechanical edit this PR made everywhere else —
  // would draw a PERMANENT forced-colours box around the heading, not a focus-only one. This pins
  // that the file stays bare (the known-good state) and never silently gains only half the fix.
  it('never carries outline-hidden without a focus:/focus-visible: prefix', () => {
    const classes = classNameAttributeValues(read('../components/PlanErrorBoundary.jsx'))
      .flatMap((text) => text.split(/\s+/).filter(Boolean));
    const bareOutlineHidden = classes.filter((c) => c === 'outline-hidden');
    expect(bareOutlineHidden).toEqual([]);
  });

  it('still has the bare outline-none this comment is about', () => {
    const classes = classNameAttributeValues(read('../components/PlanErrorBoundary.jsx'))
      .flatMap((text) => text.split(/\s+/).filter(Boolean));
    expect(classes).toContain('outline-none');
  });
});

describe('form-field focus outlines — what Tailwind compiles the bare utility to', () => {
  let compiled;

  beforeAll(async () => {
    compiled = await compileAppCss(['focus:outline-hidden', 'focus-visible:outline-hidden']);
  });

  it.each(['.focus\\:outline-hidden:focus', '.focus-visible\\:outline-hidden:focus-visible'])(
    '%s is outline-style: none normally, and a transparent 2px outline at a 2px offset under forced-colors: active',
    (selector) => {
      const outlines = declarationsIn(onlyBlock(compiled, selector))
        .filter(({ declaration }) => /^outline/.test(declaration))
        .map(({ path, declaration }) => [...path, declaration].join(' → '));
      expect(outlines).toEqual([
        'outline-style: none',
        '@media (forced-colors: active) → outline: 2px solid transparent',
        '@media (forced-colors: active) → outline-offset: 2px',
      ]);
    },
  );
});
