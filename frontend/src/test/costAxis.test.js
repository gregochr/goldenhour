import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The money labels and date labels of the cost charts. What breaks if these fail: a tick reads "£1.00" where "£1"
 * was meant, or date labels overlap each other or run off the right-hand edge. The module is imported afresh for each
 * test so that its module-level helpers are exercised by the test that reads them.
 */

let axisLabel;
let dateAxis;

beforeEach(async () => {
  vi.resetModules();
  ({ axisLabel, dateAxis } = await import('../utils/costAxis.js'));
});

describe('axisLabel', () => {
  it.each([
    ['a step under a pound shows pence', 0.5, '£3.00'],
    ['a step of exactly a pound shows none', 1, '£3'],
    ['a whole step above a pound shows none', 2, '£3'],
    ['a fractional step above a pound shows one place', 2.5, '£3.0'],
  ])('%s', (_name, step, expected) => {
    expect(axisLabel(3, step)).toBe(expected);
  });
});

describe('dateAxis', () => {
  // Five characters is 30px of text; a slot of 10px.
  const dates = ['12/09', '13/09'];

  it('spaces labels far enough apart to hold the text and the gap', () => {
    expect(dateAxis(dates, { n: 8, slot: 10, right: 40 })).toEqual({ everyNth: 4, tucked: false });
  });

  it('does not tuck the last label when it fits exactly against the right-hand edge', () => {
    expect(dateAxis(dates, { n: 8, slot: 10, right: 10 }).tucked).toBe(false);
  });

  it('tucks the last label and widens the spacing when it would overrun the edge', () => {
    expect(dateAxis(dates, { n: 8, slot: 10, right: 0 })).toEqual({ everyNth: 5, tucked: true });
  });

  it('never labels more often than the eight-label limit', () => {
    expect(dateAxis(dates, { n: 80, slot: 100, right: 50 })).toEqual({ everyNth: 10, tucked: false });
  });
});
