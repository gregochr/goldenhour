import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The watch tables (the watchable types, the tide family, the type names, the "on the light" alignments) are module
 * constants, so every test here loads the module fresh: a table is only proved by a run that reads it after loading.
 */

let mod;

beforeEach(async () => {
  vi.resetModules();
  mod = await import('../utils/watchedDates.js');
});

const TODAY = '2026-11-24';

const card = (date, over = {}) => ({
  key: `${date}:SUNRISE`, date, targetType: 'SUNRISE', dow: 'Wed', sunrise: true, time: '07:48', away: false,
  tide: null, bestReach: null, bestRating: null, ...over,
});

describe('the watchable types', () => {
  it('are the eight the server accepts, in the server\'s order', () => {
    expect(mod.WATCHABLE_TYPES).toEqual([
      'spring-tide', 'king-tide', 'supermoon', 'meteor', 'eclipse', 'lunar-eclipse', 'equinox', 'solstice',
    ]);
  });

  it('each parse as a key, and anything else does not', () => {
    for (const type of mod.WATCHABLE_TYPES) {
      expect(mod.parseWatchKey(`${type}:2026-12-14`)).toEqual({ type, date: '2026-12-14' });
      expect(mod.watchKeyOf({ type, startDate: '2026-12-14' })).toBe(`${type}:2026-12-14`);
    }
    expect(mod.parseWatchKey('aurora:2026-12-14')).toBeNull();
  });
});

describe('the tide family', () => {
  it('lets either tide type stand for the other, and no other type', () => {
    expect(mod.TIDE_FAMILY).toEqual(['spring-tide', 'king-tide']);
    const run = { id: 'r', type: 'spring-tide', startDate: '2026-12-03', endDate: '2026-12-07', coincidence: [] };
    expect(mod.entryMatchesWatch('king-tide:2026-12-03', run)).toBe(true);
    expect(mod.entryMatchesWatch('spring-tide:2026-12-03', { ...run, type: 'king-tide' })).toBe(true);
    expect(mod.entryMatchesWatch('supermoon:2026-12-03', run)).toBe(false);
  });

  it('gives a tide watch the drift a non-tide watch does not have', () => {
    const drifted = { id: 'r', type: 'king-tide', startDate: '2026-12-06', endDate: '2026-12-09', coincidence: [] };
    expect(mod.entryMatchesWatch('king-tide:2026-12-03', drifted)).toBe(true);
    const moon = { id: 'm', type: 'supermoon', startDate: '2026-12-06', endDate: '2026-12-09' };
    expect(mod.entryMatchesWatch('supermoon:2026-12-03', moon)).toBe(false);
  });
});

describe('the names of watches the feed no longer lists', () => {
  it('come from the key\'s type alone, one name per watchable type', () => {
    const names = {
      'spring-tide': 'Spring tide', 'king-tide': 'King tide', supermoon: 'Supermoon', meteor: 'Meteor shower',
      eclipse: 'Solar eclipse', 'lunar-eclipse': 'Lunar eclipse', equinox: 'Equinox', solstice: 'Solstice',
    };
    for (const [type, title] of Object.entries(names)) {
      const [row] = mod.unlistedWatches({ dates: [{ key: `${type}:2026-12-14` }], entries: [], todayStr: TODAY });
      expect(row.title).toBe(title);
      expect(row.name).toBe(`${title} · 14 Dec`);
    }
  });
});

describe('the windows a tide watch counts as on the light', () => {
  const run = { id: 'r', type: 'king-tide', title: 'King tide', startDate: '2026-12-03', endDate: '2026-12-07', coincidence: [] };
  const laneFor = (alignment) => mod.buildWatchedLanes({
    dates: [{ key: 'king-tide:2026-12-03' }], entries: [run], hotTopics: [], todayStr: '2026-12-02',
    windows: [card('2026-12-04', { tide: { lightAlignment: alignment } })],
  });

  it('are high water and low water, and nothing else', () => {
    expect(laneFor('HW')).toHaveLength(1);
    expect(laneFor('LW')).toHaveLength(1);
    expect(laneFor('NONE')).toEqual([]);
    expect(laneFor('hw')).toEqual([]);
    expect(laneFor(undefined)).toEqual([]);
  });
});
