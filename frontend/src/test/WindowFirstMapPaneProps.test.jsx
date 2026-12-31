/**
 * The whole set of props the Map pane hands `MapView`: which are there, what each is, and which change identity for each
 * single input change. `MapView` is `React.memo`, so a prop that changes identity on an idle render redraws the map.
 *
 * <p>`MapView` is a recorder here. Everything the pane reads is a knob on {@link world}; a test turns one knob, renders
 * again and asks which prop names changed.
 */
import React, { StrictMode } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { render, act } from '@testing-library/react';

const world = vi.hoisted(() => ({
  briefing: null, ask: null, list: null, screen: null, role: 'PRO_USER', log: [], seen: [],
  ratings: null, observers: [], ratingsMode: 'never',
}));

vi.mock('../components/MapView.jsx', async () => {
  const { createElement, useEffect } = await import('react');
  return {
    default: function Recorder(props) {
      world.seen.push(props);
      useEffect(() => { world.log.push('mapview-effect'); }, []);
      return createElement('div', { 'data-testid': 'stub-map' });
    },
  };
});
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({ useWindowFirstBriefing: () => world.briefing }));
vi.mock('../context/AskContext.jsx', () => ({ useAsk: () => world.ask }));
vi.mock('../context/MapListContext.jsx', () => ({ useMapList: () => world.list }));
vi.mock('../context/MapScreenContext.jsx', () => ({ useMapScreen: () => world.screen }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: world.role }) }));
vi.mock('../api/outcomeRatingApi.js', () => ({
  fetchMyRatings: vi.fn((from, to) => {
    world.log.push(`fetch ${from} ${to}`);
    return world.ratings(from, to);
  }),
  putRating: vi.fn(),
}));

import WindowFirstMapPane from '../components/WindowFirstMapPane.jsx';
import { fetchMyRatings } from '../api/outcomeRatingApi.js';
import { setRewind } from '../utils/rewind.js';
import withDefaults from '../utils/withDefaults.js';
import { MAP_VIEW_DEFAULTS } from '../components/map/mapViewDefaults.js';
import {
  buildEclipseIndex, buildScoreIndex, buildSlotIndex, buildTideAlignmentIndex,
} from '../utils/locationSheet.js';
import { buildRegionGlossIndex } from '../utils/mapCallout.js';
import { buildRegionVerdictIndex, buildShapedLeadIndex } from '../utils/mapVerdict.js';
import { buildRegionBestIndex } from '../utils/regionsJump.js';

const TODAY = '2026-08-11';
const PAST = '2026-08-10';
const NOW = new Date('2026-08-11T09:00:00Z');
const DATES = [PAST, TODAY, '2026-08-12'];

const SPOTS = [
  { id: 1, name: 'Bamburgh', lat: 55.61, lng: -1.71, regionName: 'North East', rid: 'North East', bortleClass: 4, scores: [5] },
  { id: 2, name: 'Wastwater', lat: 54.44, lng: -3.30, regionName: 'The Lakes', rid: 'The Lakes', bortleClass: 2, scores: [3] },
  { id: 3, name: 'Kelso', lat: 56.20, lng: -2.43, regionName: 'The Borders', rid: 'The Borders', bortleClass: 5, scores: [2] },
];
const REACH = new Map([[1, { driveMinutes: 40 }], [2, { driveMinutes: 120 }], [3, { driveMinutes: 400 }]]);
const row = (date) => ({ rating: 4, solarEventTime: `${date}T19:41:00`, fierySkyPotential: 70, goldenHourPotential: 60 });
const LOCATIONS = [
  {
    id: 1, name: 'Bamburgh', lat: 55.61, lon: -1.71, regionName: 'North East', locationType: ['SEASCAPE'],
    forecastsByDate: new Map([[PAST, { sunset: row(PAST) }]]),
  },
];
const CARD = {
  key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight', time: '20:41', bestRating: 4,
  confidence: 'high', away: false, pickKind: 'best', pickRegion: 'North East', badges: [], tide: null,
};
const PICK = {
  rank: 1, locationId: 1, name: 'Bamburgh', date: TODAY, targetType: 'SUNSET', shortWindow: 'Tonight', rating: 4,
  verdict: 'GO', label: 'Best',
};

function briefingValue() {
  return {
    heatSpots: SPOTS,
    heatPointSets: new Map([[CARD.key, []]]),
    heatStripCards: [CARD],
    upcomingEvents: [{ date: TODAY, targetType: 'SUNSET' }],
    reachById: REACH,
    homePlace: 'Newcastle',
    todayStr: TODAY,
    origin: null,
    effectiveReachById: new Map(),
    scoreRows: [],
    scoresLoaded: true,
    briefing: { days: [], bigSeas: [], hotTopics: [] },
    regions: [{ id: 7, name: 'North East' }],
    tideLocked: false,
    driveLocked: false,
    allowedLocationIds: null,
    reachLens: { tier: { limitMinutes: 60 } },
    reachVerdicts: { 60: [] },
    reachMeasured: true,
    windowCards: [{ key: CARD.key }],
    baseLight: null,
    homeSettingsVersion: 0,
    driveTimesVersion: 0,
    nights: {
      status: 'loading', data: null, stamp: '', retry: () => {},
    },
  };
}

function askValue() {
  return {
    pickCards: [PICK],
    selectedPick: 1,
    selectionNonce: 1,
    selectionCallout: false,
    answer: { id: 5 },
    selectPick: vi.fn(),
    registerMapContext: vi.fn((context) => world.log.push(`register ${context === null ? 'null' : 'context'}`)),
    availability: 'on',
    phase: 'idle',
  };
}

let props;
let paneEl;
let view;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  world.briefing = briefingValue();
  world.ask = askValue();
  world.list = { openList: vi.fn() };
  world.screen = { open: true };
  world.role = 'PRO_USER';
  world.log = [];
  world.seen = [];
  world.ratings = () => new Promise(() => {});
  world.observers = [];
  world.visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => world.visibility);
  global.ResizeObserver = class {
    constructor(cb) { this.cb = cb; world.observers.push(this); }

    observe() { world.log.push('resize-observe'); }

    disconnect() { this.live = false; world.log.push('resize-disconnect'); }
  };
  global.MutationObserver = class {
    constructor(cb) { world.modalChanged = () => cb([]); }

    observe() { world.log.push('mutation-observe'); }

    disconnect() { world.log.push('mutation-disconnect'); }
  };
  const realAdd = document.addEventListener.bind(document);
  vi.spyOn(document, 'addEventListener').mockImplementation((type, ...rest) => {
    if (type === 'visibilitychange') world.log.push('presence-subscribe');
    realAdd(type, ...rest);
  });
  props = {
    locations: LOCATIONS,
    dates: DATES,
    selectedDate: TODAY,
    dateChoice: 2,
    onSelectDate: vi.fn(),
    handoff: null,
    autoEventType: 'SUNSET',
    findPick: null,
    findOpen: false,
    briefingScores: new Map(),
    seasonalFeatures: [],
    homeCoords: { lat: 55, lon: -1.6 },
    mapTideMode: 'always',
    saveTideMode: vi.fn(),
    onOpenSettings: vi.fn(),
    onLoadOlderDay: vi.fn(),
    olderDayLoading: null,
    loadedPastDays: ['2026-08-09'],
    emptyPastDays: ['2026-08-09'],
    interests: { nightSkyEvents: true, darkSkyNights: false },
  };
});

afterEach(() => {
  view?.unmount();
  view = null;
  setRewind(null);
  delete global.ResizeObserver;
  delete global.MutationObserver;
  document.querySelectorAll('[data-foreign]').forEach((el) => el.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const element = () => <WindowFirstMapPane {...props} />;
function mount({ strict = false } = {}) {
  view = render(strict ? <StrictMode>{element()}</StrictMode> : element());
  paneEl = view.getByTestId('window-first-map-pane');
}
const last = () => world.seen[world.seen.length - 1];
const rerender = () => act(() => { view.rerender(element()); });
const resize = (width, height) => act(() => {
  vi.spyOn(paneEl, 'getBoundingClientRect').mockReturnValue({ width, height });
  world.observers[world.observers.length - 1].cb([]);
});
const openForeign = () => act(() => {
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.dataset.foreign = 'yes';
  document.body.appendChild(dialog);
  world.modalChanged();
});
const changedKeys = (before, after) => [...new Set([...Object.keys(before), ...Object.keys(after)])]
  .filter((key) => !Object.is(before[key], after[key]))
  .sort((a, b) => a.localeCompare(b));
const set = (patch) => { world.briefing = { ...world.briefing, ...patch }; };
const setAsk = (patch) => { world.ask = { ...world.ask, ...patch }; };
const prop = (patch) => { props = { ...props, ...patch }; };

const PROP_NAMES = [
  'askAnswerId', 'askOffered', 'askPhase', 'askPicks', 'askSelectedRank', 'askWindow', 'autoEventType',
  'baseLight', 'bigSeas', 'briefingScores', 'canLoadOlder', 'date', 'dateChoice', 'driveLocked',
  'eclipseIndex', 'emptyOlderDayDate', 'findOpen', 'findPick', 'forecastDates', 'heat', 'homeCoords',
  'hotTopics', 'interests', 'locations', 'mapTideMode', 'nights', 'olderDayDate', 'olderDayLoading', 'onAskContext',
  'onLoadOlderDay', 'onOpenList', 'onOpenSettings', 'onSelectAskPick', 'onSelectDate', 'origin',
  'outcomeRatings', 'panelShown', 'paneVisible', 'pastSolarWindows', 'planHandoff', 'ratedCounts',
  'reachById', 'reachLens', 'reachMeasured', 'reachScope', 'regionBestIndex', 'regionGlossIndex',
  'regionVerdictIndex', 'resizeNonce', 'saveTideMode', 'scoreIndex', 'scoresKnown', 'seasonalFeatures',
  'shapedLeadIndex', 'slotIndex', 'tideAlignmentIndex', 'tideLocked', 'windowCardsByKey',
];

describe('what the pane hands MapView on mount', () => {
  it('hands it exactly these props', () => {
    mount();
    expect(Object.keys(last()).sort((a, b) => a.localeCompare(b))).toEqual(PROP_NAMES);
    expect(world.seen).toHaveLength(1);
  });

  it('passes the parent\'s and the providers\' values straight through', () => {
    mount();
    const straight = {
      locations: props.locations,
      date: TODAY,
      dateChoice: 2,
      onSelectDate: props.onSelectDate,
      forecastDates: props.dates,
      autoEventType: 'SUNSET',
      findPick: null,
      findOpen: false,
      briefingScores: props.briefingScores,
      seasonalFeatures: props.seasonalFeatures,
      homeCoords: props.homeCoords,
      mapTideMode: 'always',
      saveTideMode: props.saveTideMode,
      onOpenSettings: props.onOpenSettings,
      onLoadOlderDay: props.onLoadOlderDay,
      olderDayLoading: null,
      onSelectAskPick: world.ask.selectPick,
      onOpenList: world.list.openList,
      reachById: REACH,
      reachLens: world.briefing.reachLens,
      reachMeasured: true,
      scoresKnown: true,
      origin: null,
      baseLight: null,
      tideLocked: false,
      driveLocked: false,
      bigSeas: world.briefing.briefing.bigSeas,
      hotTopics: world.briefing.briefing.hotTopics,
      nights: world.briefing.nights,
      interests: props.interests,
    };
    for (const [key, value] of Object.entries(straight)) {
      expect(last()[key], key).toBe(value);
    }
  });

  it('builds the rest from them', () => {
    mount();
    const map = last();
    expect(map.askPicks).toEqual([{
      rank: 1, locationId: 1, name: 'Bamburgh', date: TODAY, eventType: 'SUNSET', shortWindow: 'Tonight', rating: 4,
      verdict: 'GO', label: 'Best',
    }]);
    expect(map.askWindow).toEqual({ date: TODAY, eventType: 'SUNSET', nonce: 1, callout: false, locationId: 1 });
    expect([map.askSelectedRank, map.askAnswerId, map.askOffered, map.askPhase]).toEqual([1, 5, true, 'idle']);
    expect(map.planHandoff).toBeNull();
    expect([map.panelShown, map.paneVisible, map.resizeNonce]).toEqual([true, true, 0]);
    expect(map.pastSolarWindows).toEqual([expect.objectContaining({ date: PAST, targetType: 'SUNSET' })]);
    expect([map.canLoadOlder, map.olderDayDate, map.emptyOlderDayDate]).toEqual([true, '2026-08-08', '2026-08-09']);
    expect([...map.windowCardsByKey.keys()]).toEqual([CARD.key]);
    expect(map.reachScope.tierMinutes).toBe(60);
    expect(map.outcomeRatings.canRate).toBe(true);
    expect([...map.ratedCounts.keys()]).toEqual([]);
    expect(map.heat.windows.map((w) => w.key)).toEqual([CARD.key, `${PAST}:SUNSET`]);
  });

  it('builds each lookup from the served briefing and scores', () => {
    const days = [{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        shapedLeadRegion: 'North East',
        window: { tideFacts: [{ locationId: 1, locationName: 'Bamburgh', tideState: 'HIGH' }] },
        regions: [{
          regionName: 'North East',
          glossHeadline: 'Clear west',
          bestRating: 4,
          slots: [{ locationId: 1, locationName: 'Bamburgh', solarEventTime: `${TODAY}T19:41:00`, eclipse: { seen: true } }],
        }],
      }],
    }];
    const scoreRows = [{ date: TODAY, targetType: 'SUNSET', locationId: 1, locationName: 'Bamburgh', rating: 4 }];
    set({ briefing: { days }, scoreRows });
    mount();
    const lookups = [
      ['scoreIndex', buildScoreIndex, scoreRows], ['slotIndex', buildSlotIndex, days],
      ['regionGlossIndex', buildRegionGlossIndex, days], ['regionBestIndex', buildRegionBestIndex, days],
      ['regionVerdictIndex', buildRegionVerdictIndex, days], ['shapedLeadIndex', buildShapedLeadIndex, days],
      ['tideAlignmentIndex', buildTideAlignmentIndex, days], ['eclipseIndex', buildEclipseIndex, days],
    ];
    for (const [key, build, input] of lookups) {
      expect(build(input), `${key} has something in it`).not.toEqual(build([]));
      expect(last()[key], key).toEqual(build(input));
    }
  });
});

const HEAT = ['heat'];

/** One input turned, and the props that change identity because of it. */
const CHANGES = [
  ['nothing (an idle render)', () => {}, []],
  ['the clock moving on its own', () => { vi.setSystemTime(new Date('2026-08-12T00:01:00Z')); }, []],
  ['locations', () => prop({ locations: [...LOCATIONS] }),
    ['heat', 'locations', 'pastSolarWindows', 'ratedCounts']],
  ['dates', () => prop({ dates: [...DATES] }), ['forecastDates']],
  ['the selected date', () => prop({ selectedDate: '2026-08-12' }), ['date']],
  ['the date choice', () => prop({ dateChoice: 3 }), ['dateChoice']],
  ['a handoff with a source', () => prop({ handoff: { source: 'plan' } }), ['planHandoff']],
  ['a handoff with no source', () => prop({ handoff: { date: TODAY } }), []],
  ['the older days fetched', () => prop({ loadedPastDays: ['2026-08-08'] }),
    ['emptyOlderDayDate', 'olderDayDate']],
  ['the empty older days', () => prop({ emptyPastDays: [] }), ['emptyOlderDayDate']],
  ['the older-day loader going', () => prop({ onLoadOlderDay: null }),
    ['canLoadOlder', 'emptyOlderDayDate', 'olderDayDate', 'onLoadOlderDay']],
  ['the briefing', () => set({ briefing: { days: [], bigSeas: [], hotTopics: [] } }),
    ['bigSeas', 'eclipseIndex', 'heat', 'hotTopics', 'regionBestIndex', 'regionGlossIndex', 'regionVerdictIndex',
      'shapedLeadIndex', 'slotIndex', 'tideAlignmentIndex']],
  ['the score rows', () => set({ scoreRows: [] }), ['scoreIndex']],
  ['the scores failing to load', () => set({ scoresLoaded: false }), ['heat', 'scoresKnown']],
  ['the heat spots', () => set({ heatSpots: [...SPOTS] }), HEAT],
  ['the point sets', () => set({ heatPointSets: new Map() }), HEAT],
  ['the strip cards', () => set({ heatStripCards: [CARD] }), HEAT],
  ['the served windows', () => set({ upcomingEvents: [] }), HEAT],
  ['reach', () => set({ reachById: new Map(REACH) }), ['heat', 'reachById']],
  ['the home place', () => set({ homePlace: null }), HEAT],
  ['the origin', () => set({ origin: { id: 3, name: 'The Borders', baseName: 'Kelso' } }), ['heat', 'origin']],
  ['the away drive times', () => set({ effectiveReachById: new Map() }), HEAT],
  ['the served allowed ids', () => set({ allowedLocationIds: [1] }), HEAT],
  ['the home settings', () => set({ homeSettingsVersion: 1 }), HEAT],
  ['the drive times', () => set({ driveTimesVersion: 1 }), HEAT],
  ['midnight', () => set({ todayStr: '2026-08-12' }), ['heat', 'pastSolarWindows', 'ratedCounts']],
  ['the regions', () => set({ regions: [] }), ['onAskContext']],
  ['the tide lock', () => set({ tideLocked: true }), ['tideLocked']],
  ['the drive lock', () => set({ driveLocked: true }), ['driveLocked', 'reachScope']],
  ['the reach tier', () => set({ reachLens: { tier: { limitMinutes: 120 } } }), ['reachLens', 'reachScope']],
  ['a reach lens of the same tier', () => set({ reachLens: { tier: { limitMinutes: 60 } } }), ['reachLens']],
  ['the reach answers', () => set({ reachVerdicts: { 60: [] } }), ['reachScope']],
  ['reach being measured', () => set({ reachMeasured: false }), ['reachMeasured']],
  ['the window cards', () => set({ windowCards: [{ key: CARD.key }] }), ['windowCardsByKey']],
  ['the base light', () => set({ baseLight: { sunsetTime: '20:41' } }), ['baseLight']],
  ['an Admin for a Pro', () => { world.role = 'ADMIN'; }, []],
  ['a Lite for a Pro', () => { world.role = 'LITE_USER'; }, ['outcomeRatings', 'ratedCounts']],
  ['the List door', () => { world.list = { openList: vi.fn() }; }, ['onOpenList']],
  ['the pick cards', () => setAsk({ pickCards: [PICK] }), ['askPicks']],
  ['the chosen pick being chosen again', () => setAsk({ selectionNonce: 2 }), ['askWindow']],
  ['a chip choice', () => setAsk({ selectionCallout: true }), ['askWindow']],
  ['the selected rank going', () => setAsk({ selectedPick: null }), ['askSelectedRank', 'askWindow']],
  ['the answer', () => setAsk({ answer: { id: 6 } }), ['askAnswerId']],
  ['the pick callback', () => setAsk({ selectPick: vi.fn() }), ['onSelectAskPick']],
  ['the register callback', () => setAsk({ registerMapContext: vi.fn() }), ['onAskContext']],
  ['Ask going unreachable', () => setAsk({ availability: 'down' }), []],
  ['Ask going off', () => setAsk({ availability: 'off' }), ['askOffered']],
  ['the phase', () => setAsk({ phase: 'asking' }), ['askPhase']],
  ['the served nights', () => set({ nights: { status: 'failed', data: null, stamp: '', retry: () => {} } }), ['nights']],
  ['the night interests', () => prop({ interests: { nightSkyEvents: false, darkSkyNights: true } }), ['interests']],
];

describe('which props change identity for one input', () => {
  it.each(CHANGES)('%s', (_name, turn, expected) => {
    mount();
    const before = last();
    turn();
    rerender();
    expect(changedKeys(before, last())).toEqual(expected);
  });

  it('empties the past windows when the locations list is empty', () => {
    mount();
    prop({ locations: [] });
    rerender();
    expect(last().pastSolarWindows).toEqual([]);
  });

  it('leaves an absent briefingScores and seasonalFeatures to MapView, which fills each with one steady value', () => {
    delete props.briefingScores;
    delete props.seasonalFeatures;
    mount();
    rerender();
    set({ homeSettingsVersion: 1 });
    rerender();
    const filled = world.seen.map((seen) => withDefaults(seen, MAP_VIEW_DEFAULTS));
    expect(world.seen.map((seen) => [seen.briefingScores, seen.seasonalFeatures]))
      .toEqual(world.seen.map(() => [undefined, undefined]));
    expect(filled.length).toBeGreaterThanOrEqual(3);
    for (const map of filled) {
      expect(map.briefingScores).toBe(filled[0].briefingScores);
      expect(map.seasonalFeatures).toBe(filled[0].seasonalFeatures);
    }
    expect([filled[0].briefingScores, filled[0].seasonalFeatures]).toEqual([new Map(), []]);
  });

  it('defaults every other absent prop to a stable value', () => {
    for (const key of ['dateChoice', 'handoff', 'autoEventType', 'findPick', 'findOpen', 'mapTideMode',
      'saveTideMode', 'onOpenSettings', 'onLoadOlderDay', 'olderDayLoading', 'loadedPastDays', 'emptyPastDays',
      'homeCoords']) delete props[key];
    mount();
    const before = last();
    rerender();
    expect(changedKeys(before, last())).toEqual([]);
    const map = last();
    expect([map.dateChoice, map.planHandoff, map.autoEventType, map.findPick, map.findOpen, map.mapTideMode,
      map.saveTideMode, map.onOpenSettings, map.onLoadOlderDay, map.olderDayLoading, map.homeCoords])
      .toEqual([null, null, null, null, false, 'auto', null, null, null, null, undefined]);
  });
});

describe('the values only some readers and origins have', () => {
  it.each([['on', true], ['down', true], ['locked', true], ['off', false], ['pending', false]])(
    'offers Ask on the phone sheet when it is %s: %s',
    (availability, offered) => {
      setAsk({ availability });
      mount();
      expect(last().askOffered).toBe(offered);
    },
  );

  it('names no answer while the answer has no picks on the map', () => {
    setAsk({ pickCards: [], answer: { id: 5 } });
    mount();
    expect(last().askAnswerId).toBeNull();
  });

  it('takes an explicit undefined for the default, as a destructured signature does', () => {
    for (const key of ['dateChoice', 'handoff', 'autoEventType', 'findPick', 'findOpen', 'briefingScores',
      'seasonalFeatures', 'mapTideMode', 'saveTideMode', 'onOpenSettings', 'onLoadOlderDay', 'olderDayLoading',
      'loadedPastDays', 'emptyPastDays']) props[key] = undefined;
    mount();
    const map = last();
    expect([map.dateChoice, map.planHandoff, map.autoEventType, map.findPick, map.findOpen, map.mapTideMode,
      map.saveTideMode, map.onOpenSettings, map.onLoadOlderDay, map.olderDayLoading, map.emptyOlderDayDate])
      .toEqual([null, null, null, null, false, 'auto', null, null, null, null, null]);
    expect([map.briefingScores, map.seasonalFeatures]).toEqual([undefined, undefined]);
  });

  it('names no region beyond the area while planning from an away origin', () => {
    set({ origin: { id: 3, name: 'The Borders', baseName: 'Kelso' } });
    mount();
    expect(last().heat.beyondRegionNames).toEqual([]);
    set({ origin: null });
    rerender();
    expect(last().heat.beyondRegionNames).toEqual(['The Borders']);
  });

  it('watches the pane\'s box once, however often it renders', () => {
    mount();
    set({ homeSettingsVersion: 1 });
    rerender();
    resize(800, 500);
    expect(world.observers).toHaveLength(1);
  });
});

describe('the pane hidden, shown and resized', () => {
  it('turns the size nonce on each real box and hides on 0x0 without moving it', () => {
    mount();
    const at = () => [last().resizeNonce, last().panelShown, last().paneVisible];
    let before = last();
    resize(800, 500);
    expect(changedKeys(before, last())).toEqual(['resizeNonce']);
    before = last();
    resize(0, 0);
    expect(changedKeys(before, last())).toEqual(['panelShown', 'paneVisible']);
    expect(at()).toEqual([1, false, false]);
    before = last();
    resize(800, 500);
    expect(changedKeys(before, last())).toEqual(['panelShown', 'paneVisible', 'resizeNonce']);
    expect(at()).toEqual([2, true, true]);
    resize(0, 500);
    expect(at()).toEqual([3, true, true]);
    resize(800, 0);
    expect(at()).toEqual([4, true, true]);
  });

  it('is off screen while the page is hidden or unfocused', () => {
    mount();
    world.visibility = 'hidden';
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(last().paneVisible).toBe(false);
    expect(last().panelShown).toBe(true);
    world.visibility = 'visible';
    document.hasFocus.mockReturnValue(false);
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(last().paneVisible).toBe(false);
    document.hasFocus.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(last().paneVisible).toBe(true);
  });

  it.each([
    ['open', { open: true }, false],
    ['closed', { open: false }, true],
    ['absent (no provider)', null, false],
  ])('counts a foreign dialog only while the map view is open: %s', (_name, screenValue, visible) => {
    world.screen = screenValue;
    mount();
    openForeign();
    expect(last().paneVisible).toBe(visible);
  });
});

describe('Rewind and the reader\'s ratings', () => {
  it('drops the ratings, the counts and the older day in a rewind, and asks nothing', () => {
    mount();
    const before = last();
    act(() => { setRewind('2026-08-01T12:00'); });
    expect(changedKeys(before, last())).toEqual(['canLoadOlder', 'olderDayDate', 'outcomeRatings', 'ratedCounts']);
    expect([last().outcomeRatings, last().ratedCounts, last().canLoadOlder, last().olderDayDate])
      .toEqual([null, null, false, null]);
    expect(fetchMyRatings).toHaveBeenCalledTimes(1);
  });

  it('reads from the oldest past date to today, again when an older day or a refresh lands', () => {
    mount();
    expect(fetchMyRatings.mock.calls).toEqual([[PAST, TODAY]]);
    prop({ dates: ['2026-08-08', ...DATES] });
    rerender();
    prop({ locations: [...LOCATIONS] });
    rerender();
    expect(fetchMyRatings.mock.calls.slice(1)).toEqual([['2026-08-08', TODAY], ['2026-08-08', TODAY]]);
  });

  it.each([
    ['today when no date is past', [TODAY, '2026-08-12'], TODAY],
    ['the oldest of the past ones', ['2026-08-09', '2026-08-07', TODAY], '2026-08-07'],
    ['today when there are no dates', [], TODAY],
  ])('reads from %s', (_name, dates, from) => {
    prop({ dates });
    mount();
    expect(fetchMyRatings.mock.calls[0]).toEqual([from, TODAY]);
  });

  it.each([['ADMIN'], ['PRO_USER']])('%s re-reads on a refresh', (role) => {
    world.role = role;
    mount();
    prop({ locations: [...LOCATIONS] });
    rerender();
    expect(fetchMyRatings).toHaveBeenCalledTimes(2);
    expect(last().outcomeRatings.canRate).toBe(true);
  });

  it('a Lite reader reads once', () => {
    world.role = 'LITE_USER';
    mount();
    prop({ locations: [...LOCATIONS] });
    rerender();
    expect(fetchMyRatings).toHaveBeenCalledTimes(1);
    expect(last().outcomeRatings.canRate).toBe(false);
  });

  const ANSWER = [{ locationId: 1, eventDate: PAST, eventType: 'SUNSET', rating: 4 }];

  it.each([
    ['late', () => Promise.resolve(ANSWER),
      [false, [[`solar:${PAST}:SUNSET`, 1], [`solar:${TODAY}:SUNRISE`, 0], [`solar:${TODAY}:SUNSET`, 0]]]],
    ['failed', () => Promise.reject(new Error('down')), [true, []]],
  ])('hands on a %s answer as a new ratings object', async (_name, answer, expected) => {
    let release;
    world.ratings = () => new Promise((resolve, reject) => { release = () => answer().then(resolve, reject); });
    mount();
    const before = last();
    await act(async () => { release(); });
    expect(changedKeys(before, last())).toEqual(['outcomeRatings', 'ratedCounts']);
    expect([last().outcomeRatings.readFailed, [...last().ratedCounts]]).toEqual(expected);
  });
});

describe('the order things start and stop in', () => {
  it('subscribes, registers nothing, reads and observes in this order', () => {
    mount();
    expect(world.log).toEqual([
      'mapview-effect', 'presence-subscribe', 'mutation-observe', `fetch ${PAST} ${TODAY}`, 'resize-observe',
    ]);
  });

  it('tears down in this order and withdraws the Ask context', () => {
    mount();
    world.log = [];
    view.unmount();
    view = null;
    expect(world.log).toEqual(['mutation-disconnect', 'register null', 'resize-disconnect']);
  });

  it('in StrictMode reads twice, keeps one live observer and leaves the context withdrawn once on mount', () => {
    mount({ strict: true });
    expect(world.log.filter((l) => l.startsWith('fetch'))).toHaveLength(2);
    expect(world.log.filter((l) => l === 'register null')).toHaveLength(1);
    expect(world.observers).toHaveLength(2);
    expect(last().paneVisible).toBe(true);
  });

  it('registers the map\'s scope through the callback it hands down', () => {
    mount();
    act(() => { last().onAskContext({ focusRegion: 'North East' }); });
    expect(world.ask.registerMapContext).toHaveBeenCalledWith(expect.objectContaining({
      viewLabel: 'Map · North East', regionIds: [7],
    }));
  });
});
