// The scanner behind qualityDirectives.test.js (docs/engineering/code-quality-plan.md §2.1). Pure functions: a source
// string in, the lint-disable directives that switch off a size or complexity rule out. The six rules' baseline is
// eslint-suppressions.json; an inline directive would be a second, uncounted way to add debt.

export const GUARDED_RULES = [
  'complexity',
  'max-lines',
  'max-lines-per-function',
  'max-statements',
  'max-depth',
  'max-params',
];

/** A disable directive inside a comment; the rest of the line (rule list, reason) is group 1. */
const DIRECTIVE = /(?:\/\/|\/\*)\s*eslint-disable(?:-next-line|-line)?(?![\w-])(.*)$/;

/** The rule list of a directive, with the closing comment mark and any `-- reason` removed. */
function ruleList(rest) {
  return rest
    .replace(/\*\/.*$/, '')
    .replace(/(^|\s)--(\s.*)?$/, '')
    .trim();
}

/**
 * Directives in `text` that disable a guarded rule, by name or all rules at once (a bare directive has no rule list).
 * @returns {{line: number, text: string}[]}
 */
export function findGuardedDirectives(text) {
  const found = [];
  text.split('\n').forEach((raw, i) => {
    const m = DIRECTIVE.exec(raw);
    if (!m) return;
    const names = ruleList(m[1]).split(/[\s,]+/).filter(Boolean);
    if (names.length === 0 || names.some((n) => GUARDED_RULES.includes(n))) {
      found.push({ line: i + 1, text: raw.trim() });
    }
  });
  return found;
}
