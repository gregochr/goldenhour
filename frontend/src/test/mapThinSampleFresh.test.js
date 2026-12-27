import { describe, it, expect, beforeEach, vi } from 'vitest';
import { heatSpotKey } from '../utils/heatSpots.js';

/**
 * Which verdict words never wear the rated count is a module-level set, so the module is loaded fresh for
 * each test and each word is read against it.
 */
let thinRatedCount;

beforeEach(async () => {
  // Fresh load: a module-level set is static, so only a load during the test exercises it.
  vi.resetModules();
  ({ thinRatedCount } = await import('../utils/mapThinSample.js'));
});

const pool = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, skySubject: true }));
const states = new Map(pool.map((s, i) => [heatSpotKey(s), i < 4 ? 'rated' : 'unrated']));

describe('thinRatedCount — the verdict words that carry a count', () => {
  it('counts the rated places under a worth-it or maybe verdict', () => {
    expect(thinRatedCount({ verdict: { tier: 'WORTH_IT' }, states, scopePool: pool })).toBe(4);
    expect(thinRatedCount({ verdict: { tier: 'MAYBE' }, states, scopePool: pool })).toBe(4);
  });

  it.each(['UNRATED', 'STAND_DOWN', 'AWAITING'])('says nothing under a %s verdict', (tier) => {
    expect(thinRatedCount({ verdict: { tier }, states, scopePool: pool })).toBeNull();
  });
});
