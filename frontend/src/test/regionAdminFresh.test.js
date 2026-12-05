import { beforeEach, describe, expect, it, vi } from 'vitest';

// The sort accessors are a table built once at import time, so the module is loaded fresh in each test: they are only
// judged by a load that happens while the test runs.
let admin;

beforeEach(async () => {
  vi.resetModules();
  admin = await import('../utils/regionAdmin.js');
});

describe('region sort accessors', () => {
  const row = { name: 'North East', subRegionCount: 3, locationCount: 14, createdAt: '2026-03-01T09:00:00' };

  it('offers one accessor per sortable column, reading that column of a row', () => {
    const a = admin.REGION_SORT_ACCESSORS;
    expect(Object.keys(a)).toEqual(['name', 'subRegions', 'locations', 'created']);
    expect(a.name(row)).toBe('North East');
    expect(a.subRegions(row)).toBe(3);
    expect(a.locations(row)).toBe(14);
    expect(a.created(row)).toBe('2026-03-01T09:00:00');
  });

  it('sorts a region with no creation date as null rather than undefined', () => {
    expect(admin.REGION_SORT_ACCESSORS.created({ name: 'X' })).toBeNull();
  });
});
