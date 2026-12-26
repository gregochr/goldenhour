import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DARK_PALETTE } from './topicHost.js';
import { buildTopicIndex } from '../utils/windowFirstTopics.js';
import * as topics from '../utils/mapTopics.js';
import * as model from '../utils/mapViewModel.js';
import * as time from '../utils/mapScopedTime.js';
import { formatMapRoute, MAP_HASH } from '../utils/mapRoute.js';
import { topicDays } from '../utils/mapTopicDays.js';

const FRI = '2026-10-23';
const SAT = '2026-10-24';
const NOW = new Date('2026-10-23T09:00:00Z');

const solar = (date, eventType, extra = {}) => ({
  id: `solar:${date}:${eventType}`, kind: 'solar', date, eventType, badges: [], ...extra,
});

const tide = (overrides = {}) => ({
  locationName: 'North Shields', nearestType: 'HW', nearestTime: '18:00', nearestOffset: '1h after sunset',
  lightAlignment: 'HW', nearestHeight: '4.9 m', eventTime: '17:50', ...overrides,
});

const topic = (overrides = {}) => ({
  type: 'SPRING_TIDE', label: 'Spring tide', date: FRI, eventType: 'SUNSET', regions: [], locationNames: [],
  ...overrides,
});

function gridFor(hotTopics, { events = [], ...rest } = {}) {
  return topics.fourDayGrid({
    palette: DARK_PALETTE, events, topicIndex: buildTopicIndex(hotTopics), hotTopics, scopeNames: [],
    todayStr: FRI, now: NOW, ...rest,
  });
}

const chipsFor = (row, hotTopics, extra) => topics.topicsOnRow({
  palette: DARK_PALETTE, row, topicIndex: buildTopicIndex(hotTopics), hotTopics, scopeNames: [], roster: [], ...extra,
});

describe('the tide at the light', () => {
  it.each(['SPRING', '', undefined])('has no fact for the alignment %j', (lightAlignment) => {
    expect(topics.tideLightFact({ lightAlignment })).toBeNull();
  });

  it('calls a served NONE mid tide, with no alignment', () => {
    expect(topics.tideLightFact(tide({ lightAlignment: 'NONE' })).align).toBeNull();
    const [chip] = chipsFor(solar(FRI, 'SUNSET', { tide: tide({ lightAlignment: 'NONE' }) }), [topic()], {
      tideLight: true,
    });
    expect(chip.label).toContain('mid tide');
  });

  it('marks no column for mid tide', () => {
    const grid = gridFor([topic()], { events: [solar(FRI, 'SUNSET', { tide: tide({ lightAlignment: 'NONE' }) })], tideMarks: true });
    expect(grid.rows[0].marks).toEqual([]);
  });

  it('writes no range line for a peak day with no tide served on any of its columns', () => {
    const peak = topic({ tideRun: { peak: true, range: '5.1 m' } });
    const grid = gridFor([peak], { events: [solar(FRI, 'SUNSET')], tideMarks: true });
    expect(grid.rows[0].sub).toBeUndefined();
  });

  it('writes no detail panel when the open window has no tide row on it', () => {
    const dust = topic({ type: 'DUST', label: 'Dust' });
    const elsewhere = topic({ date: SAT });
    const open = solar(FRI, 'SUNSET', { tide: tide() });
    const grid = gridFor([dust, elsewhere], {
      events: [open, solar(SAT, 'SUNSET')], activeRow: open, tideMarks: true,
    });
    expect(grid.tideDetail).toBeNull();
  });

  it('is not the current window of a solar row while a night row is open', () => {
    const night = { id: 'hw', kind: 'hw', date: FRI, eventType: 'SUNSET' };
    expect(gridFor([topic()], { activeRow: night }).currentSolar).toBe(false);
  });

  it('does not mark a row as big seas when it is a topic row', () => {
    expect(gridFor([topic()]).rows[0].bigSeas).toBe(false);
  });
});

describe('the night column of a date that has passed', () => {
  it('is -1 for a night two days old', () => {
    const row = { kind: 'astro', date: '2026-10-21', eventType: 'ASTRO' };
    expect(topics.currentColumnOf(row, [FRI, SAT], FRI, null)).toBe(-1);
  });
});

describe('markPhrase', () => {
  const row = { marks: [1, 2, 3, 4].map((column) => ({ column, spoken: `at ${column}` })) };

  it('speaks the marks inside the bar, ends included, in order', () => {
    expect(topics.markPhrase(row, { start: 2, end: 3 })).toBe('at 2; at 3');
  });

  it('is empty for a row with no marks', () => {
    expect(topics.markPhrase({}, { start: 0, end: 7 })).toBe('');
  });
});

describe('topic marks on the map\'s places', () => {
  const pier = { id: 1, name: 'Pier', lat: 55, lon: -1 };
  const cove = { id: 2, name: 'Cove', lat: 55.1, lon: -1.1 };
  const nameless = { name: 'Rocks', lat: 55.2, lon: -1.2 };
  const locations = [pier, cove, nameless];
  const byId = new Map([[1, pier], [2, cove]]);
  const spotOf = (loc) => ({ id: loc.id, name: loc.name });
  const seas = [{ type: 'BIG_SEAS' }];
  const tideMark = [{ type: 'SPRING_TIDE' }];
  const args = (labelSpots, marks) => ({
    labelSpots, marks: new Map(marks), locationsById: byId, locations, spotOf,
  });
  const only = (labelSpots, marks) => model.markOnlySpotsFor(args(labelSpots, marks)).map((s) => s.name);

  it('adds each big-seas place that is not already drawn', () => {
    expect(only([], [[1, seas], ['Rocks', seas]])).toEqual(['Pier', 'Rocks']);
  });

  it('leaves out a place already drawn under another name but the same id', () => {
    expect(only([{ id: 1, name: 'Old pier' }], [[1, seas], [2, seas]])).toEqual(['Cove']);
  });

  it('leaves out a place already drawn under the same name with no id', () => {
    expect(only([{ name: 'Pier' }], [[1, seas], [2, seas]])).toEqual(['Cove']);
  });

  it('keeps one empty list while there is nothing to add', () => {
    const first = model.markOnlySpotsFor(args([{ id: 1, name: 'Pier' }], [[1, seas]]));
    const second = model.markOnlySpotsFor(args([{ id: 2, name: 'Cove' }], [[2, seas]]));
    expect(first).toEqual([]);
    expect(second).toBe(first);
  });

  it('adds one spot for a place marked both by id and by name', () => {
    const spots = model.markedSpotsFor(args([], [[1, tideMark], ['Pier', tideMark]]));
    expect(spots.map((s) => s.name)).toEqual(['Pier']);
  });
});

describe('mapTideFit', () => {
  let fit;
  beforeEach(async () => {
    vi.resetModules();
    fit = await import('../utils/mapTideFit.js');
  });

  it('indexes a window with an event time as untimed when no formatter is given', () => {
    const days = [{
      date: FRI,
      eventSummaries: [{ targetType: 'SUNSET', window: { tide: tide(), eventTime: '2026-10-23T17:50:00' } }],
    }];
    const [entry] = [...fit.buildWindowTideIndex(days).values()];
    expect(entry.time).toBeNull();
  });
});

describe('the selected place\'s times', () => {
  const formatTimeUk = (raw) => raw.slice(11, 16);
  const row = { id: 'r', kind: 'solar', date: FRI, eventType: 'SUNSET', label: 'Sunset', time: '17:00' };
  const selected = { id: 9, name: 'Own', forecastsByDate: new Map() };

  it('leaves the list itself alone when no place is selected', () => {
    const events = [row];
    expect(time.withSelectedPlaceTimes({ events, selected: null, formatTimeUk })).toBe(events);
  });

  it.each([
    ['a pending row with no time yet stays pending', '', true],
    ['a row that already has a time is not pending', '17:00', false],
  ])('%s', (name, served, pending) => {
    const [result] = time.withSelectedPlaceTimes({
      events: [{ ...row, time: served, timePending: true }], selected, formatTimeUk,
    });
    expect(Boolean(result.timePending)).toBe(pending);
  });

  it('labels the selected place\'s own pin with the row\'s time, whatever else is served for it', () => {
    const scoreIndex = undefined;
    const label = time.tooltipEventLabel({
      row, selected, locations: [{ ...selected, forecastsByDate: new Map([[FRI, {
        sunset: { solarEventTime: `${FRI}T17:45:00` }, hourly: [],
      }]]) }], scoreIndex, formatTimeUk,
    });
    expect(label({ name: 'Own' })).toBe('Sunset 17:00');
  });

  it('writes a plain label, not one per pin, for a row that is not a sunrise or sunset', () => {
    const label = time.tooltipEventLabel({
      row: { ...row, eventType: 'NIGHT' }, selected, locations: [], formatTimeUk,
    });
    expect(label).toBe('Sunset 17:00');
  });
});

describe('formatMapRoute', () => {
  it('drops a date that rolls over into the next month', () => {
    expect(formatMapRoute({ date: '2026-02-31', eventType: 'SUNSET' })).toBe(MAP_HASH);
  });
});

describe('the topic days\' tooltip', () => {
  const grid = {
    days: [{ dow: 'Friday' }],
    columns: [{ row: null }, { row: null }],
    currentColumn: 0,
    currentSpan: { start: 0, end: 0 },
    rows: [
      { type: 'A', name: 'Aurora', on: [false, true] },
      { type: 'B', name: 'Dust', on: [true, false] },
    ],
  };

  it('says when in the day a topic off this window falls', () => {
    const [day] = topicDays(grid);
    expect(day.tooltip).toEqual({ lead: 'On this window · Dust', rest: ' · Aurora at sunset' });
  });

  it('writes no tooltip and no target for a day with no topics', () => {
    const [day] = topicDays({ ...grid, rows: [] });
    expect([day.tooltip, day.target]).toEqual([null, null]);
  });
});

describe('the verdict tiers', () => {
  beforeEach(() => vi.resetModules());

  it('rank from worth it down to awaiting', async () => {
    const { shapedTierRank } = await import('../utils/mapVerdict.js');
    const tiers = ['WORTH_IT', 'MAYBE', 'UNRATED', 'STAND_DOWN', 'AWAITING'];
    expect(tiers.map(shapedTierRank)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('the mark lookup', () => {
  it('copes with a mark whose place is no longer in the list', () => {
    const marks = new Map([[99, [{ type: 'SPRING_TIDE' }]]]);
    expect(model.marksOf(marks, new Map(), { name: 'Pier' })).toEqual([]);
  });

  it('keeps an id when a second place of the same name has none', () => {
    const chips = [{ type: 'T', name: 'T', places: [{ name: 'Pier' }] }];
    const marks = model.topicMarksFor(chips, ['T'], [{ id: 1, name: 'Pier' }, { name: 'Pier' }]);
    expect([...marks.keys()]).toEqual([1]);
  });

  it('starts with no marks and nothing to add, on a fresh load', async () => {
    vi.resetModules();
    const fresh = await import('../utils/mapViewModel.js');
    expect(fresh.marksOf(new Map(), new Map(), { id: 1 })).toEqual([]);
    expect(fresh.markOnlySpotsFor({ marks: new Map(), labelSpots: [] })).toEqual([]);
  });
});
