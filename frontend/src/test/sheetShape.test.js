// @vitest-environment node
// The shapes the place card is drawn by, in scripts and in CSS (docs/engineering/foldable-layout-plan.md §3, §4).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sheetShape, isBookShape } from '../utils/sheetShape.js';
import { SPLIT_SHEET_QUERY, BOOK_QUERY, COMPACT_QUERY } from '../utils/phoneLayout.js';

/** Whether a query holds for a window: comma-separated `(a) and (b)`, the only forms these use. */
function matches(query, width, height) {
  return query.split(', ').some((one) => one.split(' and ').every((part) => {
    const orientation = /orientation: (\w+)/.exec(part);
    if (orientation) return orientation[1] === (width > height ? 'landscape' : 'portrait');
    const [, bound, side, px] = /(min|max)-(width|height): (\d+)px/.exec(part);
    const value = side === 'width' ? width : height;
    return bound === 'min' ? value >= Number(px) : value <= Number(px);
  }));
}

const WIDTHS = [320, 390, 599, 600, 639, 640, 669, 744, 759, 760, 899, 900, 956, 1024, 1100, 1101, 1280];
const HEIGHTS = [380, 440, 499, 500, 580, 619, 620, 640, 699, 700, 844, 867, 1133];
const SIZES = WIDTHS.flatMap((w) => HEIGHTS.map((h) => [w, h]));

describe('sheetShape and the split and book queries', () => {
  it('splits exactly where the stylesheet query holds', () => {
    const disagree = SIZES.filter(([w, h]) => (sheetShape(w, h) === 'split') !== matches(SPLIT_SHEET_QUERY, w, h));
    expect(disagree).toEqual([]);
  });

  it('is the book exactly where the stylesheet query holds', () => {
    const disagree = SIZES.filter(([w, h]) => isBookShape(w, h) !== matches(BOOK_QUERY, w, h));
    expect(disagree).toEqual([]);
  });

  it('is compact exactly where the stylesheet query holds', () => {
    const disagree = SIZES.filter(([w, h]) => (sheetShape(w, h) === 'compact') !== matches(COMPACT_QUERY, w, h));
    expect(disagree).toEqual([]);
  });

  it.each([
    [669, 867, 'split'], [600, 900, 'split'], [599, 900, 'plain'], [382, 580, 'compact'], [390, 664, 'plain'],
    [390, 844, 'plain'], [956, 440, 'plain'], [1280, 800, 'plain'], [640, 500, 'plain'], [375, 619, 'compact'],
  ])('reads %i x %i as %s', (width, height, shape) => {
    expect(sheetShape(width, height)).toBe(shape);
  });

  it.each([
    [951, 585, true], [900, 500, true], [1100, 699, true], [899, 600, false], [1101, 600, false], [956, 440, false],
    [1024, 768, false], [1280, 800, false],
  ])('reads %i x %i as book: %s', (width, height, book) => {
    expect(isBookShape(width, height)).toBe(book);
  });

  it('writes each query in map.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/map.css'), 'utf8');
    expect(css).toContain(`@media ${SPLIT_SHEET_QUERY} {`);
    expect(css).toContain(`@media ${BOOK_QUERY} {`);
    expect(css).toContain(`@media ${COMPACT_QUERY} {`);
  });
});
