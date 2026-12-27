import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The Tides tab's sort accessors are a module-level table, so the module is loaded fresh for each test
 * and each column's accessor is read as the sort reads it.
 */
let mod;

beforeEach(async () => {
  // Fresh load: a module-level table is static, so only a load during the test exercises it.
  vi.resetModules();
  mod = await import('../utils/tideAdmin.js');
});

const ROW = {
  name: 'North Shields',
  stats: { avgRangeMetres: 4.2, p95HighMetres: 5.1, springTideFrequency: 0.3, dataPoints: 812 },
};

describe('TIDE_SORT_ACCESSORS', () => {
  it('sorts each column by the value it shows', () => {
    const get = (key, row) => mod.TIDE_SORT_ACCESSORS[key](row);

    expect(get('name', ROW)).toBe('North Shields');
    expect(get('avgRange', ROW)).toBe(4.2);
    expect(get('p95High', ROW)).toBe(5.1);
    expect(get('spring', ROW)).toBe(0.3);
    expect(get('dataPoints', ROW)).toBe(812);
  });

  it('reads a missing figure as null, so it sorts last', () => {
    const bare = { name: 'Bamburgh', stats: {} };

    for (const key of ['avgRange', 'p95High', 'spring', 'dataPoints']) {
      expect(mod.TIDE_SORT_ACCESSORS[key](bare)).toBeNull();
    }
  });
});
