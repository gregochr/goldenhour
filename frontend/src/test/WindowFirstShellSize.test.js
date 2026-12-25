// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { Linter } from 'eslint';
import config from '../../eslint.config.js';

/**
 * `WindowFirstShell` keeps two named exceptions to the size limits, function length and complexity
 * (`shell-app-split-plan.md` §3.3). The suppressions file stores a count and enforces no size, so this holds the size.
 * Each ceiling is held over the largest function in the file, so moving the body behind a wrapper does not escape it.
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

/** The largest of what each rule counts among all functions in `source`, and whether the shell's is one of them. */
function sizeOf(source) {
  const messages = new Linter().verify(source, {
    files: ['**/*.{js,jsx}'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { noInlineConfig: true },
    rules: Object.fromEntries(Object.keys(CEILING).map((rule) => [rule, measuring(rule)])),
  }, { filename: 'WindowFirstShell.jsx' });
  const largest = Object.fromEntries(Object.entries(FOUND).map(([rule, pattern]) => {
    const counts = messages.filter((m) => m.ruleId === rule).map((m) => Number(pattern.exec(m.message)[1]));
    return [rule, counts.length ? Math.max(...counts) : null];
  }));
  return { found: messages.some((m) => m.message.includes("Function 'WindowFirstShell'")), largest };
}

describe('the size of WindowFirstShell', () => {
  const { found, largest } = sizeOf(readFileSync(SHELL, 'utf8'));

  it('has a function named WindowFirstShell to hold', () => {
    expect(found, 'no function named WindowFirstShell was found: point this test at it').toBe(true);
  });

  it.each(Object.entries(CEILING))('has not grown: %s stays at %i or under', (rule, ceiling) => {
    expect(
      largest[rule],
      `A function in WindowFirstShell.jsx grew (${rule}). Move the new code into the part or hook that owns it; `
        + 'do not raise the ceiling',
    ).toBeLessThanOrEqual(ceiling);
  });

  const BODY = '{ const a = 1; const b = 2; if (a) return b; return props; }';
  const WRAPPER = 'export default function WindowFirstShell(props) { return <ShellBody {...props} />; }';

  it.each([
    ['a function declaration', `function ShellBody(props) ${BODY}`],
    ['an arrow function', `const ShellBody = (props) => ${BODY};`],
  ])('measures the body behind a wrapper, written as %s', (_name, body) => {
    expect(sizeOf(`${body}\n${WRAPPER}`)).toStrictEqual({
      found: true, largest: { 'max-lines-per-function': 1, 'max-statements': 4, complexity: 2 },
    });
  });

  it('does not find a function that has another name', () => {
    expect(sizeOf('export default function Renamed() { return null; }').found).toBe(false);
  });
});
