import { describe, it, expect, beforeEach, vi } from 'vitest';

// Loaded afresh in each test so the module-level alert-level set is evaluated during a test.
let ALERT_WORTHY;
let isRealAlert;
let areaField;

beforeEach(async () => {
  vi.resetModules();
  ({ ALERT_WORTHY, isRealAlert, areaField } = await import('../utils/auroraBannerScores.js'));
});

describe('auroraBannerScores — which alert levels raise the banner', () => {
  it('lists MODERATE and STRONG, and nothing else', () => {
    expect([...ALERT_WORTHY].sort()).toEqual(['MODERATE', 'STRONG']);
  });

  it('treats a live MODERATE or STRONG status as a real alert and a lower one as none', () => {
    expect(isRealAlert({ level: 'MODERATE' })).toBe(true);
    expect(isRealAlert({ level: 'STRONG' })).toBe(true);
    expect(isRealAlert({ level: 'MINOR' })).toBe(false);
  });
});

describe('areaField — a site with neither id nor name', () => {
  const spot = (id, name) => ({ id, name, lat: 55, lng: -2, regionName: 'Northumberland', rid: 'Northumberland' });
  const site = (id, name, stars) => ({ id, name, lat: 55, lng: -2, rid: name, stars });
  const reachById = new Map([[2, { driveMinutes: 70 }]]);

  it('is not matched to a rated site that is nameless too: a blank name joins nothing', () => {
    const heat = [spot(null, ''), spot(2, 'Bamburgh')];
    const rated = [site(null, '', 5), site(2, 'Bamburgh', 3)];
    const field = areaField(rated, heat, reachById, null);
    expect(field.spots.map((s) => s.id)).toEqual([2]);
    expect(field.best.name).toBe('Bamburgh');
  });
});
