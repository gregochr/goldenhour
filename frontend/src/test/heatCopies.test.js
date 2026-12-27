import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rampFor } from '../utils/scoreRamp.js';

/**
 * The warm heat colours are copied into stylesheets that cannot import `palette.js`. This file is the sync guard for
 * the copies inside `index.css` that no other test reads (the guide's `.ramp` gradients and photocast.css's
 * `--heat-4/5` are pinned by `landingGuideKeys.test.js`, which reads the same `--color-heat-*` tokens):
 *
 * <p>`--color-heat-1..5` is declared three times, in this order: the dark `@theme static` block, the light theme's block
 * and the copy that restores the dark values on the light page's night island (the aurora window on a light page).
 * The dark block is pinned to the ramp by `heatTokens.test.js`; here the light block is pinned to the light ramp, and
 * the night-island copy to the dark block.
 */
const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8');

/** Every `--color-heat-<n>: #hex;` declaration in the file, in source order, as `{ n, hex }`. */
const declarations = [...css.matchAll(/--color-heat-([1-5]):\s*(#[0-9A-Fa-f]{6})\s*;/g)]
  .map((m) => ({ n: Number(m[1]), hex: m[2].toUpperCase() }));

const blockOf = (index) => declarations.slice(index * 5, index * 5 + 5).map((d) => d.hex);

describe('the copies of the heat tokens in index.css', () => {
  it('declares five tokens in each of three blocks, in whole-star order', () => {
    expect(declarations).toHaveLength(15);
    expect(declarations.map((d) => d.n)).toEqual([1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5]);
  });

  it('the light block is the light ramp sampled at each whole star', () => {
    expect(blockOf(1)).toEqual([1, 2, 3, 4, 5].map((s) => rampFor('light').hex(s)));
  });

  it('the night-island block restores the dark block exactly', () => {
    expect(blockOf(2)).toEqual(blockOf(0));
    expect(blockOf(2)).toEqual([1, 2, 3, 4, 5].map((s) => rampFor('dark').hex(s)));
  });
});
