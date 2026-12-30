import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as espree from 'espree';

/**
 * "Stood down" and "stand-down" left all reader copy (stood-down-is-poor-plan.md P7): a place the weather ruled out
 * reads Poor. This reads every string, template and JSX text in `src` (never comments or identifiers) and fails on
 * either, in any spoken or visible string. Operations and the admin run screens are excepted, as are the guide's own
 * pages, which are checked for the same words here too.
 */

const SRC = join(import.meta.dirname, '..');
const LANDING = join(import.meta.dirname, '../../../landing');
const BANNED = /\bsto{2}d[ -]down|\bstand[ -]down/i;

/** Operations (admin-only) screens, which speak the pipeline's own words. */
const EXCEPTED = new Set(['components/modelSelection/BatchInfoPanel.jsx']);

function files(dir, keep) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'test' || e.name === 'node_modules' ? [] : files(path, keep);
    return keep.test(e.name) ? [path] : [];
  });
}

/** Attributes whose value is a hook for tests or styling, never read by anyone. */
const HOOKS = new Set(['data-testid', 'className', 'id', 'data-mark', 'data-state']);

function readerStrings(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => readerStrings(n, out));
  else if (node && typeof node.type === 'string') {
    if (node.type === 'ImportDeclaration') return out;
    if (node.type === 'JSXAttribute' && HOOKS.has(node.name.name)) return out;
    if (node.type === 'Literal' && typeof node.value === 'string') out.push(node.value);
    if (node.type === 'JSXText') out.push(node.value);
    if (node.type === 'TemplateElement') out.push(node.value.cooked ?? '');
    Object.entries(node).forEach(([key, value]) => {
      if (key !== 'parent' && value && typeof value === 'object') readerStrings(value, out);
    });
  }
  return out;
}

const parse = (code) => espree.parse(code, { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } });

describe('reader copy never says a place was stood down', () => {
  it('finds a banned word in a string, a template and JSX text, and not in a comment or a hook', () => {
    const found = readerStrings(parse(
      "// stood down\nconst a = 'Stood down'; const b = `x stand-down ${a}`;\n"
      + 'const c = <p data-testid="stand-down" className="stood down">A stand down</p>;',
    )).filter((s) => BANNED.test(s));
    expect(found).toHaveLength(3);
  });

  it('holds across the app source, Operations excepted', () => {
    const offenders = files(SRC, /\.jsx?$/)
      .filter((path) => !EXCEPTED.has(relative(SRC, path)))
      .flatMap((path) => readerStrings(parse(readFileSync(path, 'utf8')))
        .filter((s) => BANNED.test(s))
        .map((s) => `${relative(SRC, path)}: ${s.trim()}`));
    expect(offenders).toEqual([]);
  });

  it('holds across the public site', () => {
    const offenders = files(LANDING, /\.html$/)
      .flatMap((path) => readFileSync(path, 'utf8').split('\n')
        .filter((line) => BANNED.test(line))
        .map((line) => `${relative(LANDING, path)}: ${line.trim().slice(0, 120)}`));
    expect(offenders).toEqual([]);
  });
});
