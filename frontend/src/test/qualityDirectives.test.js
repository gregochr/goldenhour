// The inline-directive guard for the size and complexity rules (docs/engineering/code-quality-plan.md §2.1). Their
// baseline is eslint-suppressions.json, which a sum ratchet in CI only lets shrink; an inline disable would add debt
// the ratchet cannot see. Scans every file under src, tests included, and fails naming file and line.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { findGuardedDirectives, GUARDED_RULES } from './qualityDirectives.scan.js';

const SRC = path.resolve(__dirname, '..');

function listFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else if (/\.(js|jsx|mjs|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Fixtures are assembled so this file never contains a directive itself.
const DIS = 'eslint-' + 'disable';

describe('size and complexity lint directives', () => {
  it('no file under src disables a size or complexity rule inline', () => {
    const problems = [];
    for (const file of listFiles(SRC)) {
      const name = path.relative(SRC, file).split(path.sep).join('/');
      for (const hit of findGuardedDirectives(fs.readFileSync(file, 'utf8'))) {
        problems.push(`src/${name}:${hit.line}: ${hit.text}`);
      }
    }
    expect(
      problems,
      `\nInline disables of ${GUARDED_RULES.join(', ')} are not allowed; the baseline is eslint-suppressions.json.\n${problems.join('\n')}\n`,
    ).toEqual([]);
  }, 60000);
});

describe('findGuardedDirectives', () => {
  it('catches each directive form naming a guarded rule, with its line number', () => {
    const text = [
      'const a = 1;',
      `// ${DIS}-next-line complexity`,
      `const b = 2; // ${DIS}-line max-params -- legacy`,
      `/* ${DIS} max-lines-per-function, no-console */`,
      `{/* ${DIS}-next-line max-depth */}`,
      `/* ${DIS} max-statements */`,
    ].join('\n');
    expect(findGuardedDirectives(text).map((h) => h.line)).toEqual([2, 3, 4, 5, 6]);
  });

  it('catches a bare directive, which disables every rule', () => {
    expect(findGuardedDirectives(`/* ${DIS} */\n// ${DIS}-next-line\nx();`).map((h) => h.line)).toEqual([1, 2]);
    expect(findGuardedDirectives(`/* ${DIS} -- why */`)).toHaveLength(1);
  });

  it('ignores directives for other rules, and text that only mentions the word', () => {
    const text = [
      `// ${DIS}-next-line no-console`,
      `/* ${DIS} react/prop-types, no-unused-vars */`,
      `// ${DIS}-next-line react-hooks/exhaustive-deps -- \`rescue\` closes over refs only`,
      `const s = 'complexity max-lines';`,
      `// ${DIS}d is not a directive`,
      '// complexity is a rule',
    ].join('\n');
    expect(findGuardedDirectives(text)).toEqual([]);
  });
});
