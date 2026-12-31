import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';

// Fell F4a: a two-theme world (themeFakes.js), dark unless a test flips it.
vi.mock('../hooks/useTheme.js', async () => (await import('./themeFakes.js')).fakeUseThemeModule());
vi.mock('../utils/palette.js', async (importOriginal) => (await import('./themeFakes.js')).fakePaletteModule(await importOriginal()));
import { useHeatStripModel } from '../hooks/useHeatStripModel.js';
import { favouritesValue } from './favouritesKit.jsx';
import { NO_WARNINGS } from '../context/WarningsContext.jsx';
import { GLANCE_MINUTES } from '../utils/planningArea.js';
import { bbox } from '../utils/heatField.js';
import { thumbAspect } from '../utils/heatStripModel.js';
import { LIGHT_TOPIC, setFakeTheme } from './themeFakes.js';
import { response, warning } from './warningsFixture.js';

const D4 = '2026-08-04';
const D5 = '2026-08-05';
const D6 = '2026-08-06';
const WATCH = 'spring-tide:2026-08-05';

const card = (date, type, over = {}) => ({
  key: `${date}:${type}`,
  date,
  targetType: type,
  dow: 'Tue',
  sunrise: type === 'SUNRISE',
  label: `${date} ${type}`,
  time: '21:11',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 4,
  away: false,
  pool: [],
  badges: [],
  eventIso: `${date}T${type === 'SUNRISE' ? '05:20' : '21:11'}:00`,
  warningIds: [],
  placeIds: [1],
  ...over,
});

const CARDS = [
  card(D4, 'SUNSET', { pool: [{ sky: 'CLEAR' }], movement: { regionName: 'Coast', delta: -0.9 } }),
  card(D5, 'SUNRISE', {
    bestRating: 2, tide: { lightAlignment: 'HW' }, bestReach: { rating: 4, locationId: 7, locationName: 'Crimdon' },
  }),
  card(D5, 'SUNSET', { bestRating: 1 }),
  card(D6, 'SUNRISE', { bestRating: null }),
];
const SPOTS = [
  { id: 1, name: 'A', lat: 54.5, lng: -0.6, regionName: 'Coast', rid: 'Coast' },
  { id: 3, name: 'B', lat: 57, lng: -4, regionName: 'The Highlands', rid: 'The Highlands' },
];
const REACH = new Map([[1, { driveMinutes: 66 }], [3, { driveMinutes: GLANCE_MINUTES + 1 }]]);
const RUN = {
  id: 'spring-tide:run', type: 'spring-tide', title: 'Spring tide', metric: '4.6 m', family: 'coastal',
  startDate: D5, endDate: D6, coincidence: [], dayRanges: [],
};
const tide = (date, n) => ({
  type: 'SPRING_TIDE', label: 'Spring tide', date, eventType: null, regions: [],
  tideRun: { runLabel: 'SPRING RUN', dayNumber: n, dayCount: 2 }, glance: { weather: false, value: '4.8 m', badge: 'PEAK' },
});
const SNOW = warning({
  warningId: 'snow', level: 'AMBER', weatherTypes: ['SNOW'], locationIds: [1],
  validFrom: `${D4}T00:00:00Z`, validTo: `${D5}T23:00:00Z`,
});

const onOpenLaneOnMap = () => {};
const onShowOnMap = () => {};
const onOpenWatched = () => {};

/** One stable set of inputs, so a rerender with the same object changes nothing. */
function inputs(over = {}) {
  return {
    cards: CARDS,
    spots: SPOTS,
    reachById: REACH,
    origin: null,
    todayStr: D4,
    hotTopics: [tide(D5, 1), tide(D6, 2)],
    comingUpEntries: [RUN],
    renderedEntryIds: new Set([RUN.id]),
    openableKeys: new Set([`${D5}:SUNRISE`]),
    forecastDates: [D4, D5, D6],
    onShowOnMap,
    onOpenLaneOnMap,
    onOpenWatched,
    favourites: favouritesValue({ dates: [WATCH] }),
    servedWarnings: { ...NO_WARNINGS, ...response([SNOW]) },
    shaped: false,
    groundSets: null,
    stoodSets: null,
    unratedSets: null,
    ...over,
  };
}

const model = (over) => renderHook(() => useHeatStripModel(inputs(over))).result.current;

describe('useHeatStripModel: the framing', () => {
  it('frames the planning area at home and names it, with what lies beyond it', () => {
    const m = model();
    expect(m.framed).toEqual([SPOTS[0]]);
    expect(m.scopeNames).toEqual(['Coast']);
    expect(m.beyond).toEqual(['The Highlands']);
  });

  it('fits the thumbnails to the framed spots and clamps their aspect', () => {
    const m = model();
    expect(m.fitTo).toEqual(bbox([SPOTS[0]]));
    expect(m.frameAspect).toBe(thumbAspect(bbox([SPOTS[0]])));
    expect(m.frameAspect).toBe(1);
  });

  it('frames the origin\'s own region when away, and withholds the beyond line', () => {
    const m = model({ origin: { name: 'The Highlands', baseName: 'Inverness' } });
    expect(m.framed).toEqual([SPOTS[1]]);
    expect(m.scopeNames).toEqual(['The Highlands']);
    expect(m.beyond).toEqual([]);
  });
});

describe('useHeatStripModel: the grid', () => {
  it('lays the cards out by day, with today\'s gone morning explained', () => {
    const m = model();
    expect(m.matrix.columns).toBe(3);
    expect(m.matrix.days.map((day) => [day.date, day.am, day.pm])).toEqual([
      [D4, null, CARDS[0]],
      [D5, CARDS[1], CARDS[2]],
      [D6, CARDS[3], null],
    ]);
    expect(m.matrix.days[0].amEmpty).toBe('this morning has gone');
  });

  it('names the windows that moved, biggest first', () => {
    const [mover, ...rest] = model().movers;
    expect(rest).toEqual([]);
    expect(mover).toMatchObject({
      key: `${D4}:SUNSET`, label: `${D4} SUNSET`, regionName: 'Coast', magnitude: 0.9,
    });
    expect(mover.chip).toMatchObject({ word: 'slipping', tone: 'down' });
  });

  it('reserves the sky row only while some live card has a sky', () => {
    expect(model().anySky).toBe(true);
    expect(model({ cards: [CARDS[1]] }).anySky).toBe(false);
    expect(model({ cards: [{ ...CARDS[0], away: true }] }).anySky).toBe(false);
  });

  it('draws only when there are cards and spots', () => {
    expect(model().lanesDrawn).toBe(true);
    expect(model({ cards: [] }).lanesDrawn).toBe(false);
    expect(model({ spots: [] }).lanesDrawn).toBe(false);
  });
});

describe('useHeatStripModel: the lanes follow the theme', () => {
  afterEach(() => { act(() => { setFakeTheme('dark'); }); });

  it('re-colours a topic lane (and renews the lanes) when the theme flips', () => {
    const { result } = renderHook(() => useHeatStripModel(inputs()));
    const dark = result.current.glanceLanes;
    expect(dark[0].colour).not.toBe(LIGHT_TOPIC);
    act(() => { setFakeTheme('light'); });
    expect(result.current.glanceLanes[0].colour).toBe(LIGHT_TOPIC);
    expect(result.current.glanceLanes).not.toBe(dark);
  });
});

describe('useHeatStripModel: the lanes', () => {
  it('builds one lane for the run of the tide topic on the matrix\'s columns', () => {
    const [lane, ...rest] = model().glanceLanes;
    expect(rest).toEqual([]);
    expect(lane).toMatchObject({
      key: `TIDE:SPRING RUN:2:${D5}@${D5}`,
      type: 'SPRING_TIDE',
      startCol: 2,
      endCol: 3,
      dates: [D5, D6],
      jump: { entryId: 'spring-tide:run' },
      target: `${D5}:SUNRISE`,
    });
  });

  it('marks the lane that carries a watched date with that date\'s plan', () => {
    const m = model();
    const mark = {
      date: D5,
      plan: { dow: 'Tue', event: 'sunrise 21:11', best: { id: 7, name: 'Crimdon' }, tideOnLight: true },
      window: { date: D5, eventType: 'SUNRISE' },
      bestSpot: { id: 7, name: 'Crimdon' },
    };
    expect(m.watched.decorations).toEqual(new Map([[m.glanceLanes[0].key, mark]]));
    expect(m.watched.added).toEqual([]);
    expect(m.decoratedLanes).toEqual([{ ...m.glanceLanes[0], watched: mark }]);
  });

  it('adds nothing and marks nothing for a reader whose list has not landed', () => {
    const m = model({ favourites: favouritesValue({ status: 'loading', dates: [WATCH] }) });
    expect(m.watched).toEqual({ decorations: new Map(), added: [] });
    expect(m.decoratedLanes).toBe(m.glanceLanes);
  });

  it('draws no lanes when the strip has no cards', () => {
    expect(model({ cards: [] }).lanesDrawn).toBe(false);
  });
});

describe('useHeatStripModel: the warnings', () => {
  it('matches the served warnings to each card by place and instant', () => {
    const { cardWarnings } = model();
    expect([...cardWarnings.keys()]).toEqual(CARDS.map((c) => c.key));
    expect(cardWarnings.get(`${D4}:SUNSET`).map((w) => w.warningId)).toEqual(['snow']);
    expect(cardWarnings.get(`${D5}:SUNSET`).map((w) => w.warningId)).toEqual(['snow']);
    expect(cardWarnings.get(`${D6}:SUNRISE`)).toEqual([]);
  });

  it('draws one lane over the columns the warning covers, tappable only where its window opens', () => {
    const { warningLanes } = model();
    expect(warningLanes.below).toEqual([]);
    expect(warningLanes.above.map((lane) => [lane.key, lane.startCol, lane.endCol, lane.dates, lane.tappable])).toEqual([
      [`snow@${D4}`, 1, 2, [D4, D5], false],
    ]);
    const open = model({ openableKeys: new Set([`${D4}:SUNSET`]) }).warningLanes.above;
    expect(open.map((lane) => lane.tappable)).toEqual([true]);
  });

  it('has no warning and no lane while the feature is off', () => {
    const m = model({ servedWarnings: NO_WARNINGS });
    expect(m.cardWarnings).toEqual(new Map());
    expect(m.warningLanes).toEqual({ above: [], below: [] });
  });

  it('puts a Yellow warning below the cards, on its own rows', () => {
    const yellow = warning({
      warningId: 'wind', level: 'YELLOW', weatherTypes: ['WIND'], locationIds: [1],
      validFrom: `${D4}T00:00:00Z`, validTo: `${D5}T23:00:00Z`,
    });
    const { warningLanes } = model({ servedWarnings: response([SNOW, yellow]) });
    expect(warningLanes.above.map((lane) => [lane.warning.warningId, lane.row])).toEqual([['snow', 1]]);
    expect(warningLanes.below.map((lane) => [lane.warning.warningId, lane.row])).toEqual([['wind', 1]]);
  });
});

describe('useHeatStripModel: the quiet days', () => {
  it('folds a day of windows at most two stars with nothing on it, and not one a warning or a watched date holds open', () => {
    const quiet = model({
      servedWarnings: NO_WARNINGS, favourites: favouritesValue({ dates: [] }),
    }).quietDates;
    expect([...quiet]).toEqual([D5]);
    expect([...model().quietDates]).toEqual([]);
  });
});

describe('useHeatStripModel: each card\'s own facts', () => {
  it('derives the best line and the sky from the card\'s own pool', () => {
    const { derived } = model();
    expect([...derived.keys()]).toEqual(CARDS.map((c) => c.key));
    expect(derived.get(`${D4}:SUNSET`)).toMatchObject({
      sky: { sky: 'CLEAR', count: 1, total: 1 }, clearLine: false, topics: [],
    });
    expect(derived.get(`${D5}:SUNRISE`).best).toMatchObject({ rating: 4, value: 'Crimdon', named: true, spoken: 'best place Crimdon' });
    expect(derived.get(`${D5}:SUNRISE`).sky).toBeNull();
  });

  it('names the live windows with no served rating as unscored', () => {
    expect([...model().unscored]).toEqual([`${D6}:SUNRISE`]);
    expect([...model({ cards: [{ ...CARDS[3], away: true }] }).unscored]).toEqual([]);
  });

  it('asks a shaped body\'s own places which windows are unscored', () => {
    const groundSets = new Map([[`${D5}:SUNSET`, { rated: false, allowed: [{ id: 1 }], unrated: [{ id: 1 }] }]]);
    expect([...model({ shaped: true, groundSets }).unscored]).toEqual([`${D5}:SUNSET`]);
  });

  it('counts only the stood places inside the frame', () => {
    const stoodSets = new Map([[`${D4}:SUNSET`, [{ rid: 'Coast', key: '#1' }, { rid: 'Elsewhere', key: '#9' }]]]);
    const { stoodInFrame } = model({ stoodSets });
    expect(stoodInFrame(`${D4}:SUNSET`)).toEqual([{ rid: 'Coast', key: '#1' }]);
    expect(stoodInFrame(`${D5}:SUNRISE`)).toEqual([]);
  });

  it('hatches the whole plate of an unscored window that stood nothing down', () => {
    const { plateHatched } = model();
    expect(plateHatched(CARDS[3])).toBe(true);
    expect(plateHatched(CARDS[0])).toBe(false);
    const stoodSets = new Map([[`${D6}:SUNRISE`, [{ rid: 'Coast', key: '#1' }]]]);
    expect(model({ stoodSets }).plateHatched(CARDS[3])).toBe(false);
  });

  it('hands a card its own window\'s unrated places', () => {
    const unratedSets = new Map([[`${D4}:SUNSET`, [{ id: 1 }]]]);
    const { unratedFor } = model({ unratedSets });
    expect(unratedFor(CARDS[0])).toEqual([{ id: 1 }]);
    expect(unratedFor(CARDS[1])).toBeNull();
  });
});

describe('useHeatStripModel: identities', () => {
  const FIELDS = [
    'framed', 'scopeNames', 'beyond', 'fitTo', 'frameAspect', 'movers', 'matrix', 'anySky', 'glanceLanes', 'watched',
    'decoratedLanes', 'lanesDrawn', 'cardWarnings', 'warningLanes', 'quietDates', 'derived', 'unscored',
    'stoodInFrame', 'plateHatched', 'unratedFor',
  ];
  const same = (a, b, fields) => fields.forEach((name) => expect(b[name], name).toBe(a[name]));
  const differs = (a, b, fields) => fields.forEach((name) => expect(b[name], name).not.toBe(a[name]));

  it('returns every field and nothing else', () => {
    expect(Object.keys(model()).sort()).toEqual([...FIELDS].sort());
  });

  it('keeps every returned identity when the inputs do not change', () => {
    const props = inputs();
    const { result, rerender } = renderHook(() => useHeatStripModel(props));
    const first = result.current;
    rerender();
    same(first, result.current, FIELDS);
  });

  it('keeps them when the inputs are rebuilt from the same parts', () => {
    const props = inputs();
    const { result, rerender } = renderHook((p) => useHeatStripModel(p), { initialProps: props });
    const first = result.current;
    rerender({ ...props });
    same(first, result.current, FIELDS);
  });

  it('rebuilds the framing, and what depends on it, when the origin moves, and nothing else', () => {
    const props = inputs();
    const { result, rerender } = renderHook((p) => useHeatStripModel(p), { initialProps: props });
    const first = result.current;
    rerender({ ...props, origin: { name: 'The Highlands', baseName: 'Inverness' } });
    differs(first, result.current, ['framed', 'scopeNames', 'beyond', 'fitTo', 'derived', 'stoodInFrame']);
    same(first, result.current, ['movers', 'matrix', 'anySky', 'glanceLanes', 'cardWarnings', 'unscored']);
  });

  it('rebuilds the grid, and what is laid on it, when the cards change', () => {
    const props = inputs();
    const { result, rerender } = renderHook((p) => useHeatStripModel(p), { initialProps: props });
    const first = result.current;
    rerender({ ...props, cards: [...CARDS] });
    differs(first, result.current, ['movers', 'matrix', 'glanceLanes', 'watched', 'cardWarnings', 'derived', 'unscored']);
    same(first, result.current, ['framed', 'scopeNames', 'beyond', 'fitTo', 'frameAspect']);
  });

  it('rebuilds only the warnings when the served list is replaced', () => {
    const props = inputs();
    const { result, rerender } = renderHook((p) => useHeatStripModel(p), { initialProps: props });
    const first = result.current;
    rerender({ ...props, servedWarnings: { ...props.servedWarnings } });
    differs(first, result.current, ['cardWarnings', 'warningLanes']);
    same(first, result.current, ['matrix', 'glanceLanes', 'watched', 'decoratedLanes', 'framed', 'derived', 'unscored']);
  });

  it('rebuilds the watched lanes when the reader\'s dates change identity, not when the context object does', () => {
    const props = inputs();
    const { result, rerender } = renderHook((p) => useHeatStripModel(p), { initialProps: props });
    const first = result.current;
    rerender({ ...props, favourites: { ...props.favourites } });
    same(first, result.current, ['watched', 'decoratedLanes', 'quietDates']);
    rerender({ ...props, favourites: { ...props.favourites, dates: [...props.favourites.dates] } });
    differs(first, result.current, ['watched']);
  });

  it('rebuilds the ground callbacks when the shape of the body changes', () => {
    const props = inputs();
    const { result, rerender } = renderHook((p) => useHeatStripModel(p), { initialProps: props });
    const first = result.current;
    rerender({ ...props, shaped: true });
    differs(first, result.current, ['unscored', 'stoodInFrame', 'plateHatched', 'unratedFor']);
    same(first, result.current, ['matrix', 'framed', 'derived']);
  });
});
