// @vitest-environment node
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import strykerConfig from '../../stryker.config.mjs';

/**
 * The weekly mutation run (`.github/workflows/stryker.yml`) stops if a `src/utils` file is in no shard,
 * or in two. That job runs on Wednesdays, so this runs its own "plan" script, taken from the workflow
 * file, on every PR.
 */
const workflow = readFileSync(resolve(process.cwd(), '../.github/workflows/stryker.yml'), 'utf8');

/** The `run: |` block of the step with `id: shards`, without its YAML indent. */
function planScript() {
  const lines = workflow.split('\n');
  const start = lines.indexOf('        run: |', lines.indexOf('        id: shards')) + 1;
  const end = lines.findIndex((line, i) => i >= start && line !== '' && !line.startsWith(' '.repeat(10)));
  return lines.slice(start, end).map((line) => line.slice(10)).join('\n');
}

const SCRIPT = planScript();
const trees = [];

/** A throwaway directory holding empty `src/utils` files of the given names. */
function treeWith(names) {
  const dir = mkdtempSync(join(tmpdir(), 'stryker-shards-'));
  trees.push(dir);
  mkdirSync(join(dir, 'src/utils'), { recursive: true });
  names.forEach((name) => writeFileSync(join(dir, 'src/utils', name), ''));
  return dir;
}

function plan(cwd, script = SCRIPT) {
  const out = join(treeWith([]), 'github-output');
  return spawnSync('bash', ['-c', script], { cwd, env: { ...process.env, GITHUB_OUTPUT: out }, encoding: 'utf8' });
}

const realNames = readdirSync(resolve(process.cwd(), 'src/utils')).filter((name) => name.endsWith('.js'));

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const EDGE_NAMES = [
  ...LETTERS.map((letter) => `${letter}New.js`),
  'Upper.js', '9lives.js', '_private.js',
  'm.js', 'ma.js', 'matchDay.js', 'map.js', 'mapx.js', 'mapA.js', 'mapZ.js',
  's.js', 'sa.js', 'sbNew.js', 'sc.js', 'sdNew.js',
  'w.js', 'wa.js', 'window.js', 'windows.js', 'windowFirst.js', 'windowFirstE.js', 'windowZ.js', 'withDefaults.js',
];

afterAll(() => trees.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('stryker.yml shard list', () => {
  it('covers every src/utils file exactly once', () => {
    const result = plan(process.cwd());
    expect(result.stdout).toContain(`${realNames.length} files covered exactly once`);
    expect(result.status).toBe(0);
  });

  it('has a home for any name a new file could have', () => {
    const result = plan(treeWith(EDGE_NAMES));
    expect(result.stdout).toContain(`${EDGE_NAMES.length} files covered exactly once`);
    expect(result.status).toBe(0);
  });

  it('stops on a file that no shard takes', () => {
    const broken = SCRIPT.replace('src/utils/[fh]*.js', 'src/utils/f*.js');
    expect(broken).not.toBe(SCRIPT);
    const result = plan(treeWith(['fog.js', 'haze.js']), broken);
    expect(result.stdout).toContain('< src/utils/haze.js');
    expect(result.status).toBe(1);
  });

  it('stops on a file that two shards take', () => {
    const broken = SCRIPT.replace('src/utils/[fh]*.js', 'src/utils/[afh]*.js');
    expect(broken).not.toBe(SCRIPT);
    const result = plan(treeWith(['aurora.js']), broken);
    expect(result.stdout).toContain('> src/utils/aurora.js');
    expect(result.status).toBe(1);
  });
});

describe('stryker.config.mjs', () => {
  it('leaves files outside the mutated ones as they are, so tests that read index.html pass in the dry run', () => {
    expect(strykerConfig.disableTypeChecks).toBe(false);
  });
});
