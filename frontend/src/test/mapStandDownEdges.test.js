import { describe, it, expect } from 'vitest';
import { stoodPointSetsOf } from '../utils/mapStandDown.js';

const stoodPlace = (rid, reason, key) => ({ rid, reason, key, lat: 55, lng: -1.5 });

describe('stoodPointSetsOf — the evidence gate and entry guard', () => {
  it('draws nothing for a solar window whose places are all unrated, even with a stood list', () => {
    const windowStates = new Map([[
      '2026-10-24:SUNSET',
      { stood: [stoodPlace('North', 'HIGH_CLOUD', '#1')], states: new Map([['#1', 'unrated'], ['#2', 'na']]) },
    ]]);
    expect(stoodPointSetsOf(windowStates).size).toBe(0);
  });

  it('keeps a solar window once a place is stood, and one once a place is rated', () => {
    const stood = [stoodPlace('North', 'HIGH_CLOUD', '#1')];
    const windowStates = new Map([
      ['2026-10-24:SUNSET', { stood, states: new Map([['#1', 'stood']]) }],
      ['2026-10-25:SUNRISE', { stood, states: new Map([['#2', 'rated']]) }],
    ]);
    const out = stoodPointSetsOf(windowStates);
    expect([...out.keys()]).toEqual(['2026-10-24:SUNSET', '2026-10-25:SUNRISE']);
    expect(out.get('2026-10-24:SUNSET')).toEqual(stood);
  });

  it('skips a solar window whose entry is null or undefined without throwing', () => {
    const windowStates = new Map([['2026-10-24:SUNSET', null], ['2026-10-25:SUNRISE', undefined]]);
    expect(() => stoodPointSetsOf(windowStates)).not.toThrow();
    expect(stoodPointSetsOf(windowStates).size).toBe(0);
  });

  it('skips an entry that has no states map', () => {
    const windowStates = new Map([['2026-10-24:SUNSET', { stood: [stoodPlace('North', 'HIGH_CLOUD', '#1')] }]]);
    expect(stoodPointSetsOf(windowStates).size).toBe(0);
  });
});
