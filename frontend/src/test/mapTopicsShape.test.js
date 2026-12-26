import { describe, it, expect } from 'vitest';
import { buildTopicIndex } from '../utils/windowFirstTopics.js';
import { bigSeasStyle } from '../utils/mapTopics.js';
import { DARK_PALETTE, fourDayGrid, topicStyle, topicsOnRow } from './topicHost.js';

/** The chip and strip models compared whole: key order, chip order and the keys that must be absent. */
const TODAY = '2026-10-23';
const NE = 'Northumberland & Tyneside';
const ROSTER = [{ id: 1, name: 'Bamburgh', regionName: NE }];
const STRUCTURES = new Map([[1, ROSTER[0]]]);

const king = {
  type: 'KING_TIDE', label: 'King tide', date: TODAY, eventType: 'SUNSET', regions: [NE], locationNames: ['Bamburgh'],
};
const sky = {
  type: 'AURORA', label: 'Aurora', date: TODAY, eventType: 'SUNSET', regions: [NE], locationNames: [],
};
const hot = [sky, king];
const row = {
  id: 'r', kind: 'solar', date: TODAY, eventType: 'SUNSET', tide: { lightAlignment: 'HW' },
};
const day = { date: TODAY, structures: [{ locationId: 1 }], daylightHighWater: false };

describe('topicsOnRow: the whole chip list', () => {
  const chips = topicsOnRow({
    row, topicIndex: buildTopicIndex(hot), hotTopics: hot, scopeNames: [], roster: ROSTER,
    bigSeasDay: day, locationsById: STRUCTURES, tideLight: true,
  });
  const skyStyle = topicStyle('AURORA', 'Aurora');
  const kingStyle = topicStyle('KING_TIDE', 'King tide');

  it('leads with Big seas and keeps the served order, with no extra keys', () => {
    expect(chips).toStrictEqual([
      {
        type: 'BIG_SEAS', ...bigSeasStyle(DARK_PALETTE), name: 'Big seas', where: '1 structure',
        label: 'Big seas, 1 structure', wholeSky: false, bigSeas: true, topics: [], places: [ROSTER[0]],
      },
      {
        type: 'AURORA', name: skyStyle.name, colour: skyStyle.colour, where: 'sky-wide',
        label: `${skyStyle.name}, sky-wide`, light: null, wholeSky: true, bigSeas: false, topics: [sky], places: null,
      },
      {
        type: 'KING_TIDE', name: kingStyle.name, colour: kingStyle.colour, where: `1 ${kingStyle.placeNoun ?? 'place'}`,
        label: `${kingStyle.name}, HW on the light, 1 ${kingStyle.placeNoun ? `${kingStyle.placeNoun} ` : ''}place`,
        light: { align: 'HW', text: 'HW on the light' }, wholeSky: false, bigSeas: false, topics: [king],
        places: [ROSTER[0]],
      },
    ]);
  });

  it('builds each chip in the same key order', () => {
    expect(Object.keys(chips[0])).toEqual(
      ['type', 'colour', 'name', 'where', 'label', 'wholeSky', 'bigSeas', 'topics', 'places'],
    );
    expect(Object.keys(chips[1])).toEqual(
      ['type', 'name', 'colour', 'where', 'label', 'light', 'wholeSky', 'bigSeas', 'topics', 'places'],
    );
  });

  it('names a high-water day by its time and drops an empty structure list', () => {
    const [chip] = topicsOnRow({
      row: { ...row, eventType: 'SUNRISE' }, topicIndex: new Map(), hotTopics: [], scopeNames: [],
      bigSeasDay: { date: TODAY, structures: null, daylightHighWater: true, hwTime: '2026-10-23T11:40:00Z' },
      locationsById: STRUCTURES,
    });
    expect(chip.name).toBe('Big seas · HW 12:40');
    expect([chip.where, chip.label, chip.places]).toStrictEqual([null, 'Big seas · HW 12:40', []]);
  });
});

describe('fourDayGrid: the whole model', () => {
  const events = [
    { id: 'a', kind: 'solar', date: TODAY, eventType: 'SUNSET', tide: { lightAlignment: 'HW' } },
    { id: 'b', kind: 'solar', date: TODAY, eventType: 'SUNSET' },
    { id: 'p', kind: 'solar', date: '2026-10-24', eventType: 'SUNRISE', past: true },
  ];
  const grid = fourDayGrid({
    events, topicIndex: buildTopicIndex(hot), hotTopics: hot, scopeNames: [], todayStr: TODAY,
    activeRow: events[0], bigSeas: [{ date: '2026-10-25', windowEnd: '2026-10-25T18:00:00' }], now: new Date('2026-10-23T08:00:00Z'), tideMarks: true,
  });

  it('keeps the grid, column and row key order', () => {
    expect(Object.keys(grid)).toEqual(
      ['days', 'columns', 'currentColumn', 'currentSpan', 'rows', 'hwTicks', 'currentSolar', 'tideDetail'],
    );
    expect(Object.keys(grid.columns[0])).toEqual(['index', 'date', 'eventType', 'row', 'interactive', 'current']);
    expect(grid.rows.map((r) => r.type)).toEqual(['BIG_SEAS', 'AURORA', 'KING_TIDE']);
    expect(Object.keys(grid.rows[0])).toEqual(['type', 'colour', 'name', 'bigSeas', 'on', 'bars']);
    expect(Object.keys(grid.rows[1])).toEqual(['type', 'name', 'colour', 'bigSeas', 'on', 'bars']);
  });

  it('takes the first event for a column, and shades it alone', () => {
    expect(grid.columns[1]).toStrictEqual({
      index: 1, date: TODAY, eventType: 'SUNSET', row: events[0], interactive: true, current: true,
    });
    expect(grid.columns[2].interactive).toBe(false);
    expect(grid.columns[0]).toStrictEqual({
      index: 0, date: TODAY, eventType: 'SUNRISE', row: null, interactive: false, current: false,
    });
    expect(grid.currentSpan).toStrictEqual({ start: 1, end: 1 });
  });

  it('shades the whole day for the high-water row, and nothing for a row outside the strip', () => {
    const at = (activeRow) => fourDayGrid({
      events: [], topicIndex: null, hotTopics: null, scopeNames: null, todayStr: TODAY, activeRow,
    });
    expect(at({ kind: 'hw', date: '2026-10-24' }).currentSpan).toStrictEqual({ start: 2, end: 3 });
    expect(at({ kind: 'hw', date: '2026-11-24' }).currentSpan).toBeNull();
    expect(at(null).currentSpan).toBeNull();
    expect(Object.keys(at(null))).toEqual(
      ['days', 'columns', 'currentColumn', 'currentSpan', 'rows', 'hwTicks', 'currentSolar'],
    );
  });

  it('orders rows by the first appearance in the served list, not by column', () => {
    const early = { ...king, eventType: 'SUNRISE' };
    const served = [sky, early];
    const { rows } = fourDayGrid({
      events: [], topicIndex: buildTopicIndex(served), hotTopics: served, scopeNames: [], todayStr: TODAY,
    });
    expect(rows.map((r) => r.type)).toEqual(['AURORA', 'KING_TIDE']);
  });
});
