import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/fourDayTiles.js', () => ({
  buildFourDayTiles: vi.fn(),
  buildGlanceLanes: vi.fn(),
}));
vi.mock('../utils/watchedDates.js', () => ({
  buildWatchedLanes: vi.fn(),
  watchedWithoutPlan: vi.fn(),
}));
vi.mock('../utils/warnings.js', () => ({
  buildWarningLanes: vi.fn(),
  warningsForCard: vi.fn(),
}));
vi.mock('../utils/skyCondition.js', () => ({
  commonSky: vi.fn(),
  showsClearLine: vi.fn(),
}));
vi.mock('../utils/bestReachLine.js', () => ({ bestReachLine: vi.fn() }));
vi.mock('../utils/windowFirstTopics.js', () => ({
  windowTopics: vi.fn(),
  chipClock: vi.fn(),
}));

import { buildFourDayTiles, buildGlanceLanes } from '../utils/fourDayTiles.js';
import { buildWatchedLanes, watchedWithoutPlan } from '../utils/watchedDates.js';
import { buildWarningLanes, warningsForCard } from '../utils/warnings.js';
import { commonSky, showsClearLine } from '../utils/skyCondition.js';
import { bestReachLine } from '../utils/bestReachLine.js';
import { chipClock, windowTopics } from '../utils/windowFirstTopics.js';
import { aspect, bbox } from '../utils/heatField.js';
import {
  THUMB_ASPECT_MAX, THUMB_ASPECT_MIN, anySkyIn, cardWarningsFor, decorateLanes, derivedFor, glanceLanesFor, goneSunrise,
  laneActions, laneEntryKeyOf, plateHatchedFor, quietBodyId, quietDatesOf, stoodInFrameOf, thumbAspect, unratedPlacesFor,
  unscoredKeys, warningFooterFor, warningLanesFor, watchedPlacement,
} from '../utils/heatStripModel.js';

beforeEach(() => {
  vi.resetAllMocks();
});

describe('thumbAspect: the frame clamps, which are the strip\'s and not the kernel\'s', () => {
  it('pins the band at 0.78 to 1.0', () => {
    expect(THUMB_ASPECT_MIN).toBe(0.78);
    expect(THUMB_ASPECT_MAX).toBe(1.0);
  });

  it('passes a frame already inside the band through unchanged', () => {
    const inside = bbox([{ lat: 54.0, lng: -2.0 }, { lat: 55.0, lng: -0.2 }]);
    expect(thumbAspect(inside)).toBe(aspect(inside));
    expect(thumbAspect(inside)).toBe(0.9697555802022283);
  });

  it('clamps a very wide frame up to the floor', () => {
    expect(thumbAspect(bbox([{ lat: 54.0, lng: -6.0 }, { lat: 54.1, lng: 1.0 }]))).toBe(THUMB_ASPECT_MIN);
  });

  it('clamps a very tall frame down to the ceiling', () => {
    expect(thumbAspect(bbox([{ lat: 50.0, lng: -1.6 }, { lat: 58.0, lng: -1.5 }]))).toBe(THUMB_ASPECT_MAX);
  });
});

describe('anySkyIn', () => {
  it('is true when one live card\'s pool has a sky, asking the sky of that pool', () => {
    const pool = [{ sky: 'CLEAR' }];
    commonSky.mockImplementation((p) => p[0]?.sky ?? null);
    expect(anySkyIn([{ away: false, pool: [] }, { away: false, pool }])).toBe(true);
    expect(commonSky.mock.calls).toEqual([[[]], [pool]]);
  });

  it('is false when no live card has a sky', () => {
    commonSky.mockReturnValue(null);
    expect(anySkyIn([{ away: false, pool: [{}] }])).toBe(false);
  });

  it('ignores an away card without asking its pool', () => {
    commonSky.mockReturnValue('CLEAR');
    expect(anySkyIn([{ away: true, pool: [{ sky: 'CLEAR' }] }])).toBe(false);
    expect(commonSky).not.toHaveBeenCalled();
  });

  it('reads a card with no pool as an empty one', () => {
    commonSky.mockReturnValue(null);
    expect(anySkyIn([{ away: false }])).toBe(false);
    expect(commonSky.mock.calls).toEqual([[[]]]);
  });

  it('is false for no cards at all', () => {
    expect(anySkyIn([])).toBe(false);
  });
});

describe('glanceLanesFor', () => {
  const base = {
    todayStr: '2026-08-04',
    hotTopics: [{ type: 'FOG' }],
    comingUpEntries: [{ id: 'e' }],
    renderedEntryIds: new Set(['e']),
    openableKeys: new Set(['k']),
    forecastDates: ['2026-08-04'],
    hasMapDoor: true,
    onOpenLaneOnMap: () => {},
    matrix: {
      days: [
        { date: 'd1', am: { away: false }, pm: null },
        { date: 'd2', am: { away: true }, pm: { away: true } },
        { date: 'd3', am: null, pm: { away: false } },
        { date: 'd4', am: null, pm: null },
      ],
    },
  };

  it('feeds the tile model the entries, the openable keys and the map door, and re-buckets its days onto the columns', () => {
    buildFourDayTiles.mockReturnValue({ days: ['tile'] });
    buildGlanceLanes.mockReturnValue(['lane']);
    expect(glanceLanesFor(base)).toEqual(['lane']);
    expect(buildFourDayTiles).toHaveBeenCalledWith({
      todayStr: '2026-08-04',
      hotTopics: base.hotTopics,
      entries: base.comingUpEntries,
      renderedEntryIds: base.renderedEntryIds,
      openableKeys: base.openableKeys,
      forecastDates: ['2026-08-04'],
      hasMapDoor: true,
    });
    expect(buildGlanceLanes).toHaveBeenCalledWith(['tile'], [
      { date: 'd1', live: true },
      { date: 'd2', live: false },
      { date: 'd3', live: true },
      { date: 'd4', live: false },
    ], base.hotTopics);
  });

  it('offers no openable keys when the strip has no window route', () => {
    buildFourDayTiles.mockReturnValue({ days: [] });
    glanceLanesFor({ ...base, onOpenLaneOnMap: undefined });
    expect(buildFourDayTiles.mock.calls[0][0].openableKeys).toBeNull();
  });

  it('passes the no-map-door flag through', () => {
    buildFourDayTiles.mockReturnValue({ days: [] });
    glanceLanesFor({ ...base, hasMapDoor: false });
    expect(buildFourDayTiles.mock.calls[0][0].hasMapDoor).toBe(false);
  });
});

describe('watchedPlacement', () => {
  const matrix = { days: [{ date: 'd1' }, { date: 'd2' }] };
  const topic = (key, entryId, dates) => ({ key, jump: { entryId }, dates });
  const inputs = (over = {}) => ({
    favourites: { status: 'ready', dates: [{ key: 'spring-tide:d1' }] },
    comingUpEntries: [{ id: 'run' }],
    cards: [{ key: 'c' }],
    hotTopics: [{ type: 'T' }],
    todayStr: 'd1',
    matrix,
    glanceLanes: [],
    onOpenWatched: () => {},
    ...over,
  });
  const watchedLane = (over = {}) => ({
    entryId: 'run', date: 'd1', kind: 'window', plan: { dow: 'Wed' }, window: { date: 'd1', eventType: 'SUNRISE' },
    bestSpot: { id: 7, name: 'Crimdon' }, ...over,
  });
  const NONE = { date: null, plan: null, window: null, bestSpot: null };

  beforeEach(() => {
    buildWatchedLanes.mockReturnValue([]);
    watchedWithoutPlan.mockReturnValue([]);
  });

  it('answers nothing, and asks nothing, until the reader\'s list is ready', () => {
    const result = watchedPlacement(inputs({ favourites: { status: 'loading', dates: [] } }));
    expect(result).toEqual({ decorations: new Map(), added: [], entryIds: [] });
    expect(buildWatchedLanes).not.toHaveBeenCalled();
    expect(watchedWithoutPlan).not.toHaveBeenCalled();
  });

  it('hands both builders the same arguments', () => {
    watchedPlacement(inputs());
    const args = {
      dates: [{ key: 'spring-tide:d1' }], entries: [{ id: 'run' }], windows: [{ key: 'c' }], hotTopics: [{ type: 'T' }],
      todayStr: 'd1',
    };
    expect(buildWatchedLanes).toHaveBeenCalledWith(args);
    expect(watchedWithoutPlan).toHaveBeenCalledWith(args);
  });

  it('decorates the topic lane that carries the entry that day, and reports the entry', () => {
    buildWatchedLanes.mockReturnValue([watchedLane()]);
    const host = topic('tide@d1', 'run', ['d1', 'd2']);
    const result = watchedPlacement(inputs({ glanceLanes: [host] }));
    expect(result.decorations).toEqual(new Map([['tide@d1', {
      date: 'd1', plan: { dow: 'Wed' }, window: { date: 'd1', eventType: 'SUNRISE' }, bestSpot: { id: 7, name: 'Crimdon' },
    }]]));
    expect(result.added).toEqual([]);
    expect(result.entryIds).toEqual(['run']);
  });

  it('adds a lane of its own when no topic lane carries the entry that day', () => {
    buildWatchedLanes.mockReturnValue([watchedLane({ date: 'd2' })]);
    const elsewhere = topic('tide@d1', 'run', ['d1']);
    const result = watchedPlacement(inputs({ glanceLanes: [elsewhere, topic('other', 'x', ['d2'])] }));
    expect(result.decorations).toEqual(new Map());
    expect(result.added).toEqual([{
      ...watchedLane({ date: 'd2' }), startCol: 2, endCol: 2, dates: ['d2'], tappable: true,
    }]);
    expect(result.entryIds).toEqual(['run']);
  });

  it('places each lane in its own day\'s column, leaving the row to the layout', () => {
    buildWatchedLanes.mockReturnValue([
      watchedLane({ entryId: 'a', date: 'd1' }),
      watchedLane({ entryId: 'b', date: 'd1' }),
      watchedLane({ entryId: 'c', date: 'd2' }),
    ]);
    const result = watchedPlacement(inputs());
    expect(result.added.map((lane) => [lane.entryId, lane.startCol, lane.row])).toEqual([
      ['a', 1, undefined], ['b', 1, undefined], ['c', 2, undefined],
    ]);
    expect(result.entryIds).toEqual(['a', 'b', 'c']);
  });

  it('makes only a window lane tappable, and only with a handler to tap through', () => {
    buildWatchedLanes.mockReturnValue([
      watchedLane({ entryId: 'a', kind: 'window' }),
      watchedLane({ entryId: 'b', kind: 'static' }),
    ]);
    expect(watchedPlacement(inputs()).added.map((lane) => lane.tappable)).toEqual([true, false]);
    expect(watchedPlacement(inputs({ onOpenWatched: undefined })).added.map((lane) => lane.tappable))
      .toEqual([false, false]);
  });

  it('marks, without a plan, the lane that graduates an entry whose day has no column, and reports nothing', () => {
    buildWatchedLanes.mockReturnValue([watchedLane({ date: 'gone' })]);
    const result = watchedPlacement(inputs({
      glanceLanes: [topic('t1', 'run', ['gone']), topic('t2', 'other', ['gone'])],
    }));
    expect(result.decorations).toEqual(new Map([['t1', NONE]]));
    expect(result.added).toEqual([]);
    expect(result.entryIds).toEqual([]);
  });

  it('marks every lane that carries a plan-less watched entry, once', () => {
    watchedWithoutPlan.mockReturnValue([{ entryId: 'run' }]);
    const result = watchedPlacement(inputs({
      glanceLanes: [topic('t1', 'run', ['d1']), topic('t2', 'run', ['d2']), topic('t3', 'other', ['d1'])],
    }));
    expect(result.decorations).toEqual(new Map([['t1', NONE], ['t2', NONE]]));
  });

  it('does not overwrite a lane a plan already decorated', () => {
    buildWatchedLanes.mockReturnValue([watchedLane()]);
    watchedWithoutPlan.mockReturnValue([{ entryId: 'run' }]);
    const result = watchedPlacement(inputs({ glanceLanes: [topic('t1', 'run', ['d1'])] }));
    expect(result.decorations.get('t1').plan).toEqual({ dow: 'Wed' });
  });

  it('does not overwrite a lane an earlier plan decorated with an unplaced lane\'s bare mark', () => {
    buildWatchedLanes.mockReturnValue([
      watchedLane({ entryId: 'run', date: 'd1' }),
      watchedLane({ entryId: 'run', date: 'gone' }),
    ]);
    const result = watchedPlacement(inputs({ glanceLanes: [topic('t1', 'run', ['d1', 'gone'])] }));
    expect(result.decorations.get('t1').plan).toEqual({ dow: 'Wed' });
    expect(result.entryIds).toEqual(['run']);
  });

  it('passes over a topic lane that carries no entry when marking an unplaced day or a plan-less entry', () => {
    buildWatchedLanes.mockReturnValue([watchedLane({ entryId: 'run', date: 'gone' })]);
    watchedWithoutPlan.mockReturnValue([{ entryId: 'run' }]);
    const bare = { key: 'bare', dates: ['d1'] };
    const result = watchedPlacement(inputs({ glanceLanes: [bare, topic('t1', 'run', ['d1'])] }));
    expect([...result.decorations.keys()]).toEqual(['t1']);
  });

  it('needs the host lane to span the plan\'s day, not merely carry the entry', () => {
    buildWatchedLanes.mockReturnValue([watchedLane({ date: 'd1' })]);
    const result = watchedPlacement(inputs({ glanceLanes: [topic('t1', 'run', ['d2'])] }));
    expect(result.decorations).toEqual(new Map());
    expect(result.added).toEqual([{
      ...watchedLane({ date: 'd1' }), startCol: 1, endCol: 1, dates: ['d1'], tappable: true,
    }]);
  });
});

describe('decorateLanes', () => {
  it('hands back the very same array when nothing is decorated', () => {
    const lanes = [{ key: 'a' }];
    expect(decorateLanes(lanes, { decorations: new Map() })).toBe(lanes);
  });

  it('lays each mark on its lane and leaves the others as they were', () => {
    const lanes = [{ key: 'a' }, { key: 'b' }];
    const mark = { date: 'd1', plan: null, window: null, bestSpot: null };
    const result = decorateLanes(lanes, { decorations: new Map([['b', mark]]) });
    expect(result).toEqual([{ key: 'a' }, { key: 'b', watched: mark }]);
    expect(result[0]).toBe(lanes[0]);
  });
});

describe('cardWarningsFor', () => {
  it('is empty, and asks nothing, while the feature is off', () => {
    expect(cardWarningsFor({ enabled: false }, [{ key: 'a' }])).toEqual(new Map());
    expect(warningsForCard).not.toHaveBeenCalled();
  });

  it('holds each card\'s warnings by card key', () => {
    const served = { enabled: true, warnings: [] };
    warningsForCard.mockImplementation((s, card) => (card.key === 'a' ? ['w1'] : []));
    expect(cardWarningsFor(served, [{ key: 'a' }, { key: 'b' }])).toEqual(new Map([['a', ['w1']], ['b', []]]));
    expect(warningsForCard.mock.calls).toEqual([[served, { key: 'a' }], [served, { key: 'b' }]]);
  });
});

describe('warningLanesFor', () => {
  const matrix = { days: [{ date: 'd1' }] };
  const lanes = [{ key: 'x', firstCardKey: 'c1' }, { key: 'y', firstCardKey: 'c2' }];

  it('looks each card\'s warnings up by key, and an absent card has none', () => {
    buildWarningLanes.mockReturnValue([]);
    warningLanesFor(matrix, new Map([['c1', ['w']]]), null, null);
    const [days, warningsOfCard] = buildWarningLanes.mock.calls[0];
    expect(days).toBe(matrix.days);
    expect(warningsOfCard({ key: 'c1' })).toEqual(['w']);
    expect(warningsOfCard({ key: 'c9' })).toEqual([]);
  });

  it('is not tappable without a window route', () => {
    buildWarningLanes.mockReturnValue(lanes);
    expect(warningLanesFor(matrix, new Map(), undefined, new Set(['c1'])).map((lane) => lane.tappable))
      .toEqual([false, false]);
  });

  it('is tappable only where the openable set holds the lane\'s first card', () => {
    buildWarningLanes.mockReturnValue(lanes);
    expect(warningLanesFor(matrix, new Map(), () => {}, new Set(['c1'])).map((lane) => lane.tappable))
      .toEqual([true, false]);
  });

  it('is tappable everywhere when the openable keys are not a set', () => {
    buildWarningLanes.mockReturnValue(lanes);
    expect(warningLanesFor(matrix, new Map(), () => {}, null).map((lane) => lane.tappable)).toEqual([true, true]);
    expect(warningLanesFor(matrix, new Map(), () => {}, ['c1']).map((lane) => lane.tappable)).toEqual([true, true]);
  });

  it('keeps every other field of the lane', () => {
    buildWarningLanes.mockReturnValue([lanes[0]]);
    expect(warningLanesFor(matrix, new Map(), () => {}, null)).toEqual([{ key: 'x', firstCardKey: 'c1', tappable: true }]);
  });
});

describe('quietDatesOf', () => {
  const card = (rating) => ({ bestRating: rating, away: false });
  const day = (date, am, pm) => ({
    date, am, pm, amEmpty: null, pmEmpty: null,
  });
  const matrix = {
    days: [
      day('d1', card(2), card(1)),
      day('d2', card(2), card(3)),
      day('d3', card(2), card(2)),
      day('d4', card(null), card(1)),
    ],
  };
  const quiet = (warningLanes = [], added = [], topics = []) => [...quietDatesOf(matrix, warningLanes, { added }, topics)];

  it('folds the days whose every window is served and at most two stars', () => {
    expect(quiet()).toEqual(['d1', 'd3']);
  });

  it('keeps a day open that carries a warning lane', () => {
    expect(quiet([{ dates: ['d1'] }])).toEqual(['d3']);
  });

  it('keeps a day open that carries a watched lane of its own', () => {
    expect(quiet([], [{ dates: ['d3'] }])).toEqual(['d1']);
  });

  it('keeps a day open that carries a watched topic lane, and ignores a plain one', () => {
    expect(quiet([], [], [{ dates: ['d1'], watched: { date: 'd1' } }, { dates: ['d3'] }])).toEqual(['d3']);
  });
});

describe('laneEntryKeyOf', () => {
  const lanes = [{ jump: { entryId: 'b' } }, { jump: null }, { jump: { entryId: 'a' } }, { jump: { entryId: 'b' } }];

  it('is empty when the strip draws nothing', () => {
    expect(laneEntryKeyOf(false, lanes, { entryIds: ['z'] })).toBe('');
  });

  it('joins the lanes\' and the watched entries, once each, sorted', () => {
    expect(laneEntryKeyOf(true, lanes, { entryIds: ['c', 'a'] })).toBe('a\nb\nc');
  });

  it('is empty when nothing carries an entry', () => {
    expect(laneEntryKeyOf(true, [{ jump: null }], { entryIds: [] })).toBe('');
  });

  it('sorts by locale order, not by character code', () => {
    expect(laneEntryKeyOf(true, [{ jump: { entryId: 'B' } }, { jump: { entryId: 'a' } }], { entryIds: [] }))
      .toBe(['B', 'a'].sort((x, y) => x.localeCompare(y)).join('\n'));
  });
});

describe('derivedFor', () => {
  it('holds, by card key, the best line, the sky, the clear line and only the clocked topics', () => {
    const pool = [{ sky: 'CLEAR' }];
    const cards = [{ key: 'a', pool, badges: ['b1', 'b2'] }, { key: 'b', badges: [] }];
    bestReachLine.mockImplementation((card) => `best-${card.key}`);
    commonSky.mockImplementation((p) => p[0]?.sky ?? null);
    showsClearLine.mockImplementation((card, sky) => sky === 'CLEAR');
    windowTopics.mockImplementation((key) => (key === 'a'
      ? [{ badge: 'b1' }, { badge: 'b2' }] : []));
    chipClock.mockImplementation((badge) => (badge === 'b2' ? '05:13' : null));
    const topicIndex = { index: true };
    const result = derivedFor(cards, topicIndex, ['North']);
    expect(result).toEqual(new Map([
      ['a', { best: 'best-a', sky: 'CLEAR', clearLine: true, topics: [{ badge: 'b2' }] }],
      ['b', { best: 'best-b', sky: null, clearLine: false, topics: [] }],
    ]));
    expect(windowTopics.mock.calls).toEqual([['a', ['b1', 'b2'], topicIndex, ['North']], ['b', [], topicIndex, ['North']]]);
    expect(showsClearLine.mock.calls).toEqual([[cards[0], 'CLEAR', pool], [cards[1], null, []]]);
  });

  it('is empty for no cards', () => {
    expect(derivedFor([], {}, [])).toEqual(new Map());
  });
});

describe('unscoredKeys', () => {
  it('names the live windows whose served best rating is missing', () => {
    const cards = [
      { key: 'a', bestRating: null },
      { key: 'b', bestRating: 3 },
      { key: 'c' },
      { key: 'd', bestRating: 0 },
    ];
    expect([...unscoredKeys(cards, false, null)]).toEqual(['a', 'c']);
  });

  it('never names an away window', () => {
    expect([...unscoredKeys([{ key: 'a', away: true, bestRating: null }], false, null)]).toEqual([]);
    expect([...unscoredKeys([{ key: 'a', away: true, bestRating: null }], true, new Map([['a', { rated: false, allowed: [1] }]]))])
      .toEqual([]);
  });

  it('asks the places of a shaped body, and ignores its served rating', () => {
    const grounds = new Map([
      ['a', { rated: false, allowed: [1] }],
      ['b', { rated: true, allowed: [1] }],
      ['c', { rated: false, allowed: [] }],
      ['d', { allowed: [1] }],
    ]);
    const cards = ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, bestRating: 3 }));
    expect([...unscoredKeys(cards, true, grounds)]).toEqual(['a']);
  });

  it('is silent for a shaped body whose grounds have not loaded', () => {
    const cards = [{ key: 'a', bestRating: null }];
    expect([...unscoredKeys(cards, true, null)]).toEqual([]);
    expect([...unscoredKeys(cards, true, {})]).toEqual([]);
  });
});

describe('stoodInFrameOf', () => {
  const stood = new Map([['k', [
    { rid: 'North', key: '#1' }, { rid: 'South', key: '#2' }, { rid: 'North', key: '#3' },
  ]]]);

  it('keeps the stood places inside the scope regions', () => {
    expect(stoodInFrameOf(stood, ['North'], false, null, 'k').map((p) => p.key)).toEqual(['#1', '#3']);
  });

  it('is empty for a window with no stood list, or no lookup at all', () => {
    expect(stoodInFrameOf(stood, ['North'], false, null, 'other')).toEqual([]);
    expect(stoodInFrameOf(null, ['North'], false, null, 'k')).toEqual([]);
  });

  it('reads a lookup that is not a Map as no stood list', () => {
    expect(stoodInFrameOf({}, ['North'], false, null, 'k')).toEqual([]);
    expect(stoodInFrameOf(stood, ['North'], true, {}, 'k')).toEqual([]);
  });

  it('limits a shaped body to the reader\'s own places', () => {
    const grounds = new Map([['k', { allowed: [{ id: 3 }] }]]);
    expect(stoodInFrameOf(stood, ['North'], true, grounds, 'k').map((p) => p.key)).toEqual(['#3']);
  });

  it('shows a shaped body none when its grounds are unknown', () => {
    expect(stoodInFrameOf(stood, ['North'], true, null, 'k')).toEqual([]);
    expect(stoodInFrameOf(stood, ['North'], true, new Map(), 'k')).toEqual([]);
  });
});

describe('plateHatchedFor and unratedPlacesFor', () => {
  const card = { key: 'k' };
  const none = () => [];
  const some = () => [{}];
  const grounds = new Map([['k', { unrated: ['mine'] }]]);
  const own = new Map([['k', ['theirs']]]);

  it('hatches the whole plate of an unscored window that stood nothing down, never over a shaped body', () => {
    expect(plateHatchedFor(false, new Set(['k']), none, card)).toBe(true);
    expect(plateHatchedFor(true, new Set(['k']), none, card)).toBe(false);
    expect(plateHatchedFor(false, new Set(), none, card)).toBe(false);
    expect(plateHatchedFor(false, new Set(['k']), some, card)).toBe(false);
  });

  it('hatches the window\'s own unrated list for an unshaped body', () => {
    expect(unratedPlacesFor({
      shaped: false, unscored: new Set(['k']), stoodInFrame: none, groundSets: grounds, unratedSets: own,
    }, card)).toEqual(['theirs']);
  });

  it('hatches the reader\'s own unrated places on a shaped, unscored window that stood nothing down', () => {
    expect(unratedPlacesFor({
      shaped: true, unscored: new Set(['k']), stoodInFrame: none, groundSets: grounds, unratedSets: own,
    }, card)).toEqual(['mine']);
  });

  it('falls back to the window\'s own list when a shaped window is scored or stood something down', () => {
    expect(unratedPlacesFor({
      shaped: true, unscored: new Set(), stoodInFrame: none, groundSets: grounds, unratedSets: own,
    }, card)).toEqual(['theirs']);
    expect(unratedPlacesFor({
      shaped: true, unscored: new Set(['k']), stoodInFrame: some, groundSets: grounds, unratedSets: own,
    }, card)).toEqual(['theirs']);
  });

  it('is null for a shaped, unscored window whose grounds are absent or are not a Map', () => {
    const base = {
      shaped: true, unscored: new Set(['k']), stoodInFrame: none, unratedSets: own,
    };
    expect(unratedPlacesFor({ ...base, groundSets: null }, card)).toBeNull();
    expect(unratedPlacesFor({ ...base, groundSets: {} }, card)).toBeNull();
  });

  it('is null when the window\'s own unrated lookup is not a Map', () => {
    expect(unratedPlacesFor({
      shaped: false, unscored: new Set(), stoodInFrame: none, groundSets: null, unratedSets: {},
    }, card)).toBeNull();
  });

  it('is null when there is nothing to hatch', () => {
    expect(unratedPlacesFor({
      shaped: true, unscored: new Set(['k']), stoodInFrame: none, groundSets: new Map(), unratedSets: null,
    }, card)).toBeNull();
    expect(unratedPlacesFor({
      shaped: false, unscored: new Set(), stoodInFrame: none, groundSets: null, unratedSets: new Map(),
    }, card)).toBeNull();
  });
});

describe('goneSunrise', () => {
  it('is home\'s sunrise, verbatim', () => {
    expect(goneSunrise(null, { sunrise: '05:20' })).toBe('05:20');
  });

  it('is null away from home, with no light yet, or with a sunrise that is not text', () => {
    expect(goneSunrise({ name: 'Leeds' }, { sunrise: '05:20' })).toBeNull();
    expect(goneSunrise(null, null)).toBeNull();
    expect(goneSunrise(null, { sunrise: 5 })).toBeNull();
    expect(goneSunrise(null, {})).toBeNull();
  });
});

describe('quietBodyId', () => {
  it('names the phone\'s one body by the prefix and the date', () => {
    expect(quietBodyId(':r1:', '2026-08-05')).toBe(':r1:-2026-08-05');
  });

  it('adds the row for one of the desktop\'s two cells', () => {
    expect(quietBodyId(':r1:', '2026-08-05', 'am')).toBe(':r1:-2026-08-05-am');
    expect(quietBodyId(':r1:', '2026-08-05', 'pm')).toBe(':r1:-2026-08-05-pm');
  });
});

describe('laneActions', () => {
  const handlers = () => ({
    onOpenWatched: vi.fn(), onShowOnMap: vi.fn(), onOpenLaneOnMap: vi.fn(),
  });

  it('presses a watched lane through to its window and best place, from the pressed element', () => {
    const h = handlers();
    const { tapWatched } = laneActions(h);
    tapWatched({ window: { date: 'd1' }, bestSpot: { id: 7, name: 'Crimdon', rating: 4 } }, 'el');
    expect(h.onOpenWatched).toHaveBeenCalledWith({
      window: { date: 'd1' }, focus: { kind: 'location', id: 7, name: 'Crimdon' }, from: 'el',
    });
  });

  it('presses a watched lane with no best place through with no focus', () => {
    const h = handlers();
    laneActions(h).tapWatched({ window: { date: 'd1' }, bestSpot: null }, 'el');
    expect(h.onOpenWatched).toHaveBeenCalledWith({ window: { date: 'd1' }, focus: null, from: 'el' });
  });

  it('opens a warning lane on its first card, and nothing without a window route', () => {
    const h = handlers();
    laneActions(h).tapWarning({ firstCardKey: 'c1' });
    expect(h.onOpenLaneOnMap).toHaveBeenCalledWith('c1');
    expect(() => laneActions({ ...h, onOpenLaneOnMap: undefined }).tapWarning({ firstCardKey: 'c1' })).not.toThrow();
  });

  describe('laneRoute', () => {
    const watchedLane = { watched: { window: { date: 'd1' }, date: 'd1' }, mapDoor: { date: 'd1' }, target: 'w' };

    it('is the watched route for a decorated lane with a handler, whole on the desktop', () => {
      expect(laneActions(handlers()).laneRoute(watchedLane)).toBe('watched');
    });

    it('is the watched route on the phone only on the plan\'s own day', () => {
      const { laneRoute } = laneActions(handlers());
      expect(laneRoute(watchedLane, 'd1')).toBe('watched');
      expect(laneRoute(watchedLane, 'd2')).toBe('map');
    });

    it('is the map door when the lane has one and no plan to open', () => {
      const { laneRoute } = laneActions(handlers());
      expect(laneRoute({ mapDoor: { date: 'd1' }, target: 'w' })).toBe('map');
      expect(laneRoute({ watched: { window: null }, mapDoor: { date: 'd1' } })).toBe('map');
    });

    it('is this strip\'s own window when only a target and a route exist', () => {
      expect(laneActions(handlers()).laneRoute({ target: 'w' })).toBe('window');
    });

    it('is nowhere without a target, or without a window route', () => {
      expect(laneActions(handlers()).laneRoute({})).toBeNull();
      expect(laneActions({ ...handlers(), onOpenLaneOnMap: undefined }).laneRoute({ target: 'w' })).toBeNull();
    });

    it('does not take the watched route without a watched handler', () => {
      expect(laneActions({ ...handlers(), onOpenWatched: undefined }).laneRoute(watchedLane)).toBe('map');
    });
  });

  describe('tapTopic', () => {
    const family = { type: 'SNOW_FRESH', tapType: 'SNOW_TOPS', mapDoor: { date: 'd1', eventType: 'SUNSET' }, target: 'w' };

    it('names the tapping member, not the lane\'s first, on the map route', () => {
      const h = handlers();
      laneActions(h).tapTopic(family, 'el');
      expect(h.onShowOnMap).toHaveBeenCalledWith({
        kind: 'event', date: 'd1', eventType: 'SUNSET', topicType: 'SNOW_TOPS',
      });
    });

    it('names the tapping member on the window route too', () => {
      const h = handlers();
      laneActions(h).tapTopic({ ...family, mapDoor: null }, 'el');
      expect(h.onOpenLaneOnMap).toHaveBeenCalledWith('w', 'SNOW_TOPS');
    });

    it('presses a decorated lane through the watched route, with the plan', () => {
      const h = handlers();
      laneActions(h).tapTopic({ watched: { window: { date: 'd1' }, bestSpot: null, date: 'd1' } }, 'el');
      expect(h.onOpenWatched).toHaveBeenCalledWith({ window: { date: 'd1' }, focus: null, from: 'el' });
      expect(h.onShowOnMap).not.toHaveBeenCalled();
      expect(h.onOpenLaneOnMap).not.toHaveBeenCalled();
    });

    it('presses a map-door lane through the map with its event and topic type', () => {
      const h = handlers();
      laneActions(h).tapTopic({ mapDoor: { date: 'd1', eventType: 'SUNRISE' }, type: 'FOG' }, 'el');
      expect(h.onShowOnMap).toHaveBeenCalledWith({
        kind: 'event', date: 'd1', eventType: 'SUNRISE', topicType: 'FOG',
      });
      expect(h.onOpenWatched).not.toHaveBeenCalled();
      expect(h.onOpenLaneOnMap).not.toHaveBeenCalled();
    });

    it('presses any other lane through its own window route with its topic type', () => {
      const h = handlers();
      laneActions(h).tapTopic({ target: 'd1:SUNRISE', type: 'FOG' }, 'el');
      expect(h.onOpenLaneOnMap).toHaveBeenCalledWith('d1:SUNRISE', 'FOG');
      expect(h.onShowOnMap).not.toHaveBeenCalled();
    });

    it('asks the phone day before taking the watched route', () => {
      const h = handlers();
      laneActions(h).tapTopic({
        watched: { window: { date: 'd1' }, date: 'd1' }, target: 'd2:SUNRISE', type: 'FOG',
      }, 'el', 'd2');
      expect(h.onOpenWatched).not.toHaveBeenCalled();
      expect(h.onOpenLaneOnMap).toHaveBeenCalledWith('d2:SUNRISE', 'FOG');
    });
  });
});

describe('warningFooterFor', () => {
  const served = {
    enabled: true, stale: true, lastCheckedAt: '2026-08-04T12:00:00Z', attribution: 'Met Office', metOfficeUrl: 'https://mo',
  };
  const lanes = [{ dates: ['d1', 'd2'] }, { dates: ['d3'] }];

  it('is null while the feature is off', () => {
    expect(warningFooterFor({ ...served, enabled: false }, lanes, 'd1', null)).toBeNull();
  });

  it('for the whole grid, attributes when any lane is drawn and says stale', () => {
    expect(warningFooterFor(served, lanes, 'd1', null)).toEqual({
      showAttribution: true, stale: true, lastCheckedAt: '2026-08-04T12:00:00Z', attribution: 'Met Office', href: 'https://mo',
    });
  });

  it('for the whole grid with no lanes, does not attribute', () => {
    expect(warningFooterFor(served, [], 'd1', null).showAttribution).toBe(false);
  });

  it('for one day, attributes only when a lane sits on it', () => {
    expect(warningFooterFor(served, lanes, 'd1', 'd2').showAttribution).toBe(true);
    expect(warningFooterFor(served, lanes, 'd1', 'd4').showAttribution).toBe(false);
  });

  it('for one day, says stale on the first day only', () => {
    expect(warningFooterFor(served, lanes, 'd1', 'd1').stale).toBe(true);
    expect(warningFooterFor(served, lanes, 'd1', 'd2').stale).toBe(false);
  });

  it('does not say stale when the served list is fresh', () => {
    expect(warningFooterFor({ ...served, stale: false }, lanes, 'd1', null).stale).toBe(false);
    expect(warningFooterFor({ ...served, stale: false }, lanes, 'd1', 'd1').stale).toBe(false);
  });
});
