import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The stood ground is only ever drawn for a solar window, which a module-level set names, so the module is
 * loaded fresh for each test and a night window is read against it.
 */
let stoodPointSetsOf;

beforeEach(async () => {
  // Fresh load: a module-level set is static, so only a load during the test exercises it.
  vi.resetModules();
  ({ stoodPointSetsOf } = await import('../utils/mapStandDown.js'));
});

const stood = [{ rid: 'North', reason: 'HIGH_CLOUD', key: '#1', lat: 55, lng: -1.5 }];
const entry = { stood, states: new Map([['#1', 'stood']]) };

describe('stoodPointSetsOf — which windows are hatched', () => {
  it('hatches a sunrise and a sunset window', () => {
    const out = stoodPointSetsOf(new Map([['2026-10-24:SUNRISE', entry], ['2026-10-24:SUNSET', entry]]));

    expect([...out.keys()]).toEqual(['2026-10-24:SUNRISE', '2026-10-24:SUNSET']);
  });

  it('never hatches an astro or aurora night, whatever it holds', () => {
    const out = stoodPointSetsOf(new Map([['2026-10-24:ASTRO', entry], ['2026-10-24:AURORA', entry]]));

    expect(out.size).toBe(0);
  });
});
