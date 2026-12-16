// The controls guard (screen-spec.md §3 Controls; docs/engineering/ui-controls-plan.md §3 and §10). It scans every
// source file for the glyphs, labels, sizes and radii the standard replaces, and compares the counts with
// controlsStandard.allowlist.js in BOTH directions, so the list can neither be exceeded nor go stale.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { scanJs, scanCss, compareToAllowlist } from './controlsStandard.scan.js';
import { ALLOWLIST, CURRENT_PHASE } from './controlsStandard.allowlist.js';

const SRC = path.resolve(__dirname, '..');

/** The primitives themselves draw the glyphs the rules forbid everywhere else. */
const FIXED_EXEMPTIONS = [
  { file: 'components/shared/CloseButton.jsx', reason: 'draws the one close mark' },
  { file: 'components/shared/Chevron.jsx', reason: 'draws the one disclosure mark' },
  { file: 'components/shared/Caret.jsx', reason: 'draws the one menu mark' },
  { file: 'utils/palette.js', reason: 'the one module that holds a raw colour in JS, named by role (Fell F2c)' },
];

function listFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'test' && dir === SRC) continue;
      out.push(...listFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function rel(file) {
  return path.relative(SRC, file).split(path.sep).join('/');
}

function scanTree() {
  const exempt = new Set(FIXED_EXEMPTIONS.map((e) => e.file));
  const found = {};
  for (const file of listFiles(SRC)) {
    const name = rel(file);
    if (exempt.has(name) || /\.(test|spec)\.[jt]sx?$/.test(name)) continue;
    let counts = null;
    if (/\.jsx?$/.test(name)) counts = scanJs(fs.readFileSync(file, 'utf8'));
    else if (name.endsWith('.css')) counts = scanCss(fs.readFileSync(file, 'utf8'), name);
    if (counts && Object.keys(counts).length > 0) found[name] = counts;
  }
  return found;
}

describe('controls standard guard', () => {
  it('matches the allowlist exactly, file by file and rule by rule', () => {
    const problems = compareToAllowlist(scanTree(), ALLOWLIST, CURRENT_PHASE);
    expect(problems, `\n${problems.join('\n')}\n`).toEqual([]);
  }, 60000);

  it('names a reason for every fixed exemption', () => {
    for (const e of FIXED_EXEMPTIONS) {
      expect(e.reason.length).toBeGreaterThan(0);
      expect(fs.existsSync(path.join(SRC, e.file))).toBe(true);
    }
  });
});
