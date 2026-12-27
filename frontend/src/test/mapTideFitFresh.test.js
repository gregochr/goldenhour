import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EVENT_KIND } from '../utils/mapEvents.js';

/**
 * The tide-fit helpers order a spot's wanted waters through two module-level lists (the order a set is
 * printed in, and the order a tie is broken in), so the module is loaded fresh for each test.
 */
let mod;

beforeEach(async () => {
  // Fresh load: module-level lists are static, so only a load during the test exercises them.
  vi.resetModules();
  mod = await import('../utils/mapTideFit.js');
});

const bounds = () => {
  const make = (s, w, n, e) => ({
    pad(r) {
      const dLat = (n - s) * r;
      const dLng = (e - w) * r;
      return make(s - dLat, w - dLng, n + dLat, e + dLng);
    },
    contains([lat, lng]) {
      return lat >= s && lat <= n && lng >= w && lng <= e;
    },
  });
  return make(50, -2, 51, -1);
};

const dimmed = (name, tideTypes) => ({
  name, lat: 50.5, lng: -1.5, coastal: true, tideTier: 'miss', tideTypes,
});

const ROW = { kind: EVENT_KIND.SOLAR, date: '2026-09-10', eventType: 'SUNSET', tide: { locationName: 'Rep' } };

describe('wantPhrase: the order a set of waters is printed in', () => {
  it('prints high, mid and low in that order whatever order the location lists them', () => {
    expect(mod.wantPhrase(['LOW', 'HIGH'])).toBe('high water or low water');
    expect(mod.wantPhrase(['LOW', 'MID', 'HIGH'])).toBe('high water, mid tide or low water');
    expect(mod.wantPhrase(['MID'])).toBe('mid tide');
  });
});

describe('stripModel: the dominant want on a tie', () => {
  const dominantOf = (...wants) => mod.stripModel({
    row: ROW, spots: wants.map((w, i) => dimmed(`Spot ${i}`, [w])), bounds: bounds(),
  }).dominantWant;

  it('breaks an equal count high before low before mid', () => {
    expect(dominantOf('MID', 'LOW', 'HIGH')).toBe('HIGH');
    expect(dominantOf('MID', 'LOW')).toBe('LOW');
    expect(dominantOf('MID')).toBe('MID');
  });

  it('lets a bigger count beat the tie order', () => {
    expect(dominantOf('HIGH', 'MID', 'MID')).toBe('MID');
  });
});

describe('stripModel: no window on screen', () => {
  it('is not visible, and does not throw, when there is no row at all', () => {
    const model = mod.stripModel({ row: null, spots: [dimmed('A', ['HIGH'])], bounds: bounds() });

    expect(model.visible).toBe(false);
  });
});
