import { describe, it, expect } from 'vitest';
import { overCeiling, totalsByKind } from '../../scripts/entryBudget.mjs';

const CEILINGS = { js: 1000, css: 200 };
const files = (js, css) => [
  { name: '/assets/index-A.js', gzip: js },
  { name: '/assets/index-C.css', gzip: css },
];

describe('entry size limit', () => {
  it.each([
    ['under', 999, 199],
    ['exactly at', 1000, 200],
  ])('passes %s both ceilings', (_label, js, css) => {
    expect(overCeiling(files(js, css), CEILINGS)).toEqual([]);
  });

  it('fails JS one byte over, leaving CSS alone', () => {
    expect(overCeiling(files(1001, 200), CEILINGS)).toEqual([
      { kind: 'js', size: 1001, ceiling: 1000, over: 1, largest: [{ name: '/assets/index-A.js', gzip: 1001 }] },
    ]);
  });

  it('fails CSS one byte over, leaving JS alone', () => {
    expect(overCeiling(files(1000, 201), CEILINGS)).toEqual([
      { kind: 'css', size: 201, ceiling: 200, over: 1, largest: [{ name: '/assets/index-C.css', gzip: 201 }] },
    ]);
  });

  it('reports both kinds when both are over', () => {
    expect(overCeiling(files(1500, 250), CEILINGS).map(({ kind, over }) => [kind, over]))
      .toEqual([['js', 500], ['css', 50]]);
  });

  it('sums the files of a kind and names its three largest, biggest first', () => {
    const many = [300, 500, 100, 400].map((gzip) => ({ name: `/assets/c${gzip}.js`, gzip }));
    const [breach] = overCeiling(many, CEILINGS);
    expect(breach.size).toBe(1300);
    expect(breach.largest.map((f) => f.gzip)).toEqual([500, 400, 300]);
  });

  it('counts nothing for no files', () => {
    expect(totalsByKind([])).toEqual({ js: 0, css: 0 });
  });

  it('refuses a file of a kind that has no ceiling', () => {
    const font = [{ name: '/assets/figtree-F.woff2', gzip: 10 }];
    expect(() => overCeiling(font, CEILINGS)).toThrow('/assets/figtree-F.woff2: no size ceiling');
  });
});
