import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SRC = resolve(__dirname, '..');
const SELF = resolve(__dirname, 'noBoltGuard.test.js');
// Assembled from parts so this file never contains the literals it forbids.
const BANNED = [
  ['Bolt', 'Icon'].join(''),
  ['wf', 'bolt'].join('-'),
  String.fromCodePoint(0x26a1),
  ['\\u26', 'a1'].join(''),
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('Big seas has one picture: the breaking wave', () => {
  it('never brings back the bolt component, its class or the U+26A1 emoji in frontend/src', () => {
    const offenders = walk(SRC)
      .filter((p) => /\.(jsx?|css)$/.test(p) && p !== SELF)
      .flatMap((p) => {
        const text = readFileSync(p, 'utf8').toLowerCase();
        return BANNED.filter((b) => text.includes(b.toLowerCase())).map((b) => `${p}: ${b}`);
      });
    expect(offenders).toEqual([]);
  });
});
