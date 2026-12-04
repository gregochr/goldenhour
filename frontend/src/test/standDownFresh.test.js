import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The stand-down cause words are a module-level table, so the module is loaded fresh for each test and each
 * served reason is read against it.
 */
let mod;

beforeEach(async () => {
  // Fresh load: a module-level table is static, so only a load during the test exercises it.
  vi.resetModules();
  mod = await import('../utils/standDown.js');
});

describe('standDown cause words', () => {
  it('words each weather reason in one plain word, and is frozen', () => {
    expect(mod.STAND_DOWN_CAUSE_WORD).toEqual({
      HIGH_CLOUD: 'cloud', PRECIPITATION: 'rain', LOW_VISIBILITY: 'visibility', GENERIC: 'weather',
    });
    expect(Object.isFrozen(mod.STAND_DOWN_CAUSE_WORD)).toBe(true);
  });

  it('names the cause of a set of places that share one reason, and calls a mix weather', () => {
    expect(mod.standDownCauseWord(['HIGH_CLOUD', 'HIGH_CLOUD'])).toBe('cloud');
    expect(mod.standDownCauseWord(['PRECIPITATION'])).toBe('rain');
    expect(mod.standDownCauseWord(['LOW_VISIBILITY'])).toBe('visibility');
    expect(mod.standDownCauseWord(['HIGH_CLOUD', 'PRECIPITATION'])).toBe('weather');
  });

  it('names no cause for one place whose reason is generic, missing or unknown', () => {
    expect(mod.stoodPlaceCauseWord('HIGH_CLOUD')).toBe('cloud');
    expect(mod.stoodPlaceCauseWord('GENERIC')).toBeNull();
    expect(mod.stoodPlaceCauseWord(null)).toBeNull();
    expect(mod.stoodPlaceCauseWord('SOMETHING_NEW')).toBeNull();
  });
});
