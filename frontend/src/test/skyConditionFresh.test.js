import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The sky tables (the server's precedence order, the words, the wet skies, the skies that read "... sky") are
 * built when the module loads, so the module is loaded fresh for each test and the helpers are read against them.
 */
let mod;

beforeEach(async () => {
  // Fresh load: module-level tables are static, so only a load during the test exercises them.
  vi.resetModules();
  mod = await import('../utils/skyCondition.js');
});

describe('skyCondition tables', () => {
  it('keeps the server\'s fourteen skies in its precedence order, wet first', () => {
    expect(mod.SKY_ORDER).toEqual([
      'THUNDER', 'SNOW', 'SLEET', 'RAIN', 'SHOWERS', 'DRIZZLE', 'FOG', 'MIST', 'HIGH_CLOUD', 'CLEAR',
      'MOSTLY_CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'OVERCAST',
    ]);
  });

  it('has a word for every sky', () => {
    expect(mod.SKY_LABEL).toEqual({
      THUNDER: 'Thunder',
      SNOW: 'Snow',
      SLEET: 'Sleet',
      RAIN: 'Rain',
      SHOWERS: 'Showers',
      DRIZZLE: 'Drizzle',
      FOG: 'Fog',
      MIST: 'Mist',
      HIGH_CLOUD: 'High cloud',
      CLEAR: 'Clear',
      MOSTLY_CLEAR: 'Mostly clear',
      PARTLY_CLOUDY: 'Partly cloudy',
      CLOUDY: 'Cloudy',
      OVERCAST: 'Overcast',
    });
  });

  it('names the six skies with something falling', () => {
    expect(mod.WET_SKIES).toEqual(['DRIZZLE', 'SHOWERS', 'RAIN', 'SLEET', 'SNOW', 'THUNDER']);
    for (const sky of mod.WET_SKIES) {
      expect(mod.showsClearLine({ verdict: 'STAND_DOWN' }, { sky: 'CLEAR' }, [{ sky }])).toBe(false);
    }
    expect(mod.showsClearLine({ verdict: 'STAND_DOWN' }, { sky: 'CLEAR' }, [{ sky: 'FOG' }])).toBe(true);
  });

  it('adds "sky" to the clear-to-overcast skies and to no other', () => {
    expect(mod.skyPhrase('CLEAR')).toBe('clear sky');
    expect(mod.skyPhrase('MOSTLY_CLEAR')).toBe('mostly clear sky');
    expect(mod.skyPhrase('PARTLY_CLOUDY')).toBe('partly cloudy sky');
    expect(mod.skyPhrase('CLOUDY')).toBe('cloudy sky');
    expect(mod.skyPhrase('OVERCAST')).toBe('overcast sky');
    expect(mod.skyPhrase('RAIN')).toBe('rain');
    expect(mod.skyPhrase('HIGH_CLOUD')).toBe('high cloud');
    expect(mod.skyPhrase('FOG')).toBe('fog');
  });
});
