import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DARK_PALETTE } from './topicHost.js';
import { buildTopicIndex } from '../utils/windowFirstTopics.js';

/**
 * The strip model's module-level tables (the chip style, the tide-type sets, the high / low words, the
 * night kinds, the column count, the weekday formatter) are built when the module loads. The module is
 * loaded fresh for each test so a table that is built wrongly shows in what the model then does with it.
 */
const FRI = '2026-10-23';
const SAT = '2026-10-24';
const NOW = new Date('2026-10-23T09:00:00Z');

let mod;

beforeEach(async () => {
  // Fresh load: module-level tables are static, so only a load during the test exercises them.
  vi.resetModules();
  mod = await import('../utils/mapTopics.js');
});

const solar = (date, eventType, extra = {}) => ({
  id: `solar:${date}:${eventType}`, kind: 'solar', date, eventType, badges: [], ...extra,
});

const topic = (overrides = {}) => ({
  type: 'SPRING_TIDE', label: 'Spring tide', date: FRI, eventType: null, regions: [], locationNames: [], ...overrides,
});

const tide = (overrides = {}) => ({
  locationName: 'North Shields',
  nearestType: 'HW',
  nearestTime: '18:00',
  nearestOffset: '1h09 after sunrise',
  lightAlignment: 'HW',
  nearestHeight: '4.9 m',
  eventTime: '06:50',
  ...overrides,
});

function gridFor(hotTopics, { events = [], scopeNames = [], ...rest } = {}) {
  return mod.fourDayGrid({
    palette: DARK_PALETTE, events, topicIndex: buildTopicIndex(hotTopics), hotTopics, scopeNames, todayStr: FRI, now: NOW, ...rest,
  });
}

describe('mapTopics module tables', () => {
  it('styles the Big seas chip tide-teal with no glyph, from the theme\'s palette', () => {
    expect(mod.bigSeasStyle(DARK_PALETTE)).toEqual({ colour: '#92D6EC', glyph: null, name: 'Big seas' });
  });

  it('memoises the Big seas style per palette, so its identity is stable in a dependency list', () => {
    const other = { ...DARK_PALETTE, topicBigSeas: '#123456' };
    expect(mod.bigSeasStyle(DARK_PALETTE)).toBe(mod.bigSeasStyle(DARK_PALETTE));
    expect(mod.bigSeasStyle(other)).not.toBe(mod.bigSeasStyle(DARK_PALETTE));
    expect(mod.bigSeasStyle(other).colour).toBe('#123456');
  });

  it('gives the tide-at-the-light treatment to the spring and king tides and the storm surge only', () => {
    expect([...mod.TIDE_LIGHT_TYPES].sort()).toEqual(['KING_TIDE', 'SPRING_TIDE', 'STORM_SURGE']);
  });

  it('has a strip of four days and eight columns, every row drawn across all eight', () => {
    const grid = gridFor([topic()]);

    expect(mod.GRID_DAYS).toBe(4);
    expect(mod.GRID_COLUMNS).toBe(8);
    expect(grid.columns).toHaveLength(8);
    expect(grid.rows[0].on).toHaveLength(8);
  });

  it('names each day of the strip by its full weekday', () => {
    const grid = gridFor([]);

    expect(grid.days.map((d) => d.dow)).toEqual(['Friday', 'Saturday', 'Sunday', 'Monday']);
  });

  it('speaks a high-water light as high water and a low-water light as low water', () => {
    const events = [
      solar(FRI, 'SUNRISE', { tide: tide() }),
      solar(FRI, 'SUNSET', { tide: tide({ lightAlignment: 'LW', nearestType: 'LW' }) }),
    ];
    const grid = gridFor([topic()], { events, activeRow: events[1], tideMarks: true });

    expect(grid.rows[0].marks.map((m) => m.spoken)).toEqual([
      'high water on the light Friday sunrise, 18:00, 1h09 after',
      'low water on the light Friday sunset, 18:00, 1h09 after',
    ]);
    expect(grid.tideDetail.kindWord).toBe('low');
  });

  it('gives only the spring and king tide rows the biggest-day sub-line, never the storm surge', () => {
    const events = [solar(FRI, 'SUNRISE', { tide: tide() })];
    const tideRun = { peak: true, range: '5.1 m' };
    const rowFor = (type) => gridFor(
      [topic({ type, label: type, eventType: 'SUNRISE', tideRun })], { events, tideMarks: true },
    ).rows[0];

    expect(rowFor('SPRING_TIDE').sub).toEqual({ dow: 'Friday', range: '5.1 m' });
    expect(rowFor('KING_TIDE').sub).toEqual({ dow: 'Friday', range: '5.1 m' });
    expect(rowFor('STORM_SURGE')).not.toHaveProperty('sub');
  });

  it('puts the tide-run row ahead of the surge row in the detail line whichever the server listed first', () => {
    const events = [solar(FRI, 'SUNRISE', { tide: tide() })];
    const surge = topic({ type: 'STORM_SURGE', label: 'Storm surge', eventType: 'SUNRISE' });
    const king = topic({ type: 'KING_TIDE', label: 'King tide', eventType: 'SUNRISE' });

    for (const hot of [[surge, king], [king, surge]]) {
      expect(gridFor(hot, { events, activeRow: events[0], tideMarks: true }).tideDetail.type).toBe('KING_TIDE');
    }
  });

  it('puts an astro or aurora night in its date\'s sunset column and any other row kind nowhere', () => {
    const dates = [FRI, SAT, '2026-10-25', '2026-10-26'];

    expect(mod.currentColumnOf({ kind: 'astro', date: SAT }, dates, FRI)).toBe(3);
    expect(mod.currentColumnOf({ kind: 'aur', date: SAT }, dates, FRI)).toBe(3);
    expect(mod.currentColumnOf({ kind: 'hw', date: SAT }, dates, FRI)).toBe(-1);
  });

  it('lists a night row\'s own NIGHT topics, for an astro night as for an aurora one', () => {
    const night = topic({ type: 'AURORA', label: 'Aurora', eventType: 'NIGHT' });
    const args = { topicIndex: null, hotTopics: [night], scopeNames: [] };

    for (const kind of ['astro', 'aur']) {
      const chips = mod.topicsOnRow({ palette: DARK_PALETTE, row: { id: `${kind}:${FRI}`, kind, date: FRI }, ...args });
      expect(chips.map((c) => c.type)).toEqual(['AURORA']);
    }
  });
});
