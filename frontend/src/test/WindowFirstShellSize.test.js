// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { Linter } from 'eslint';
import config from '../../eslint.config.js';

/**
 * `WindowFirstShell` keeps two named exceptions to the size limits, function length and complexity
 * (`shell-app-split-plan.md` §3.3). The suppressions file stores a count and enforces no size, so this holds the size.
 *
 * <p>⚠️ These numbers may only go DOWN. When a change makes the function smaller, lower them to match.
 */
const CEILING = { 'max-lines-per-function': 338, 'max-statements': 40, complexity: 31 };

const SHELL = resolve(process.cwd(), 'src/components/WindowFirstShell.jsx');
const FOUND = {
  'max-lines-per-function': /too many lines \((\d+)\)/,
  'max-statements': /too many statements \((\d+)\)/,
  complexity: /complexity of (\d+)/,
};

/** The repo's own options for a rule, with its limit at zero so that every function reports its size. */
function measuring(rule) {
  const [, option] = config.find((entry) => entry.rules?.[rule]).rules[rule];
  return ['error', typeof option === 'object' ? { ...option, max: 0 } : 0];
}

/** What the three rules count for the function named `WindowFirstShell` in `source`. */
function sizeOf(source) {
  const messages = new Linter().verify(source, {
    files: ['**/*.{js,jsx}'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { noInlineConfig: true },
    rules: Object.fromEntries(Object.keys(CEILING).map((rule) => [rule, measuring(rule)])),
  }, { filename: 'WindowFirstShell.jsx' });
  return Object.fromEntries(Object.entries(FOUND).map(([rule, pattern]) => {
    const message = messages.find((m) => m.ruleId === rule && m.message.includes("Function 'WindowFirstShell'"));
    return [rule, message ? Number(pattern.exec(message.message)[1]) : null];
  }));
}

describe('the size of WindowFirstShell', () => {
  const size = sizeOf(readFileSync(SHELL, 'utf8'));

  it.each(Object.entries(CEILING))('has not grown: %s stays at %i or under', (rule, ceiling) => {
    expect(size[rule], 'no function named WindowFirstShell was found: point this test at it').not.toBeNull();
    expect(
      size[rule],
      `WindowFirstShell grew (${rule}). Move the new code into the part or hook that owns it; do not raise the ceiling`,
    ).toBeLessThanOrEqual(ceiling);
  });

  it('finds nothing to measure in a file whose function has another name', () => {
    expect(sizeOf('export default function Renamed() { return null; }')).toStrictEqual({
      'max-lines-per-function': null, 'max-statements': null, complexity: null,
    });
  });
});
