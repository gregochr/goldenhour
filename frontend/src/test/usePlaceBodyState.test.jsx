/**
 * Everything `usePlaceBodyState` returns, whole and in order, for the places and windows the map hands it; which
 * values keep their identity across an idle render; and when the server is asked for the admin's list.
 */
import { StrictMode } from 'react';
import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';

import {
  LIVE, PAST, PAST_SUNRISE, PLACE, TODAY, YESTERDAY, api, ratingServer, ratingWorld, served,
} from './ratingPinKit.jsx';
import { getWarnings } from '../api/warningsApi.js';
import { WarningsProvider } from '../context/WarningsContext.jsx';
import { usePlaceBodyState } from '../hooks/usePlaceBodyState.js';
import { setRewind } from '../utils/rewind.js';
import { buildSlotIndex } from '../utils/locationSheet.js';
import { response, warning } from './warningsFixture.js';

vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));

ratingWorld();
beforeEach(() => { getWarnings.mockResolvedValue({ enabled: false, warnings: [] }); });

const KEY = `7|${YESTERDAY}|SUNSET`;
const RECORD = { rating: 3, updatedAt: 'x', seen: 'MIST' };
const ratingsValue = (over = {}) => ({
  covers: () => true,
  mine: new Map([[KEY, RECORD]]),
  saving: new Set(),
  saveError: new Set(),
  tagSaving: new Set(),
  tagSaveError: new Set(),
  ...over,
});
const args = (over = {}) => ({
  location: PLACE, event: PAST, userRole: 'PRO_USER', ratings: ratingsValue(), slotIndex: null, scoreIndex: null,
  ...over,
});

async function render(props, wrapper = undefined) {
  const view = renderHook((p) => usePlaceBodyState(p), { initialProps: props, wrapper });
  await act(async () => {});
  return view;
}
/** The plain values: functions and the slot list read apart. */
function plain(state) {
  const rest = { ...state };
  for (const key of [
    'setChanging', 'setAdminOpen', 'slotRatings', 'accessNote', 'setNoteTitle', 'setNoteOpen', 'moved', 'placeEventTime',
  ]) {
    delete rest[key];
  }
  return rest;
}

const KEYS = [
  'locKey', 'blockKey', 'isHide', 'changing', 'setChanging', 'adminOpen', 'setAdminOpen', 'showRating', 'ratingKey',
  'myRating', 'ratingSaving', 'ratingFailed', 'tagSaving', 'tagFailed', 'ratingLayout', 'isAdmin', 'slotRatings',
  'adminLayout', 'windowWarnings', 'warningLayout', 'moved', 'placeEventTime', 'accessNote', 'noteSignpost', 'noteTitle', 'setNoteTitle',
  'noteOpen', 'setNoteOpen',
];
const BASE = {
  locKey: 7, blockKey: `7|${PAST.id}`, isHide: false, changing: false, adminOpen: false, showRating: true,
  ratingKey: KEY, myRating: RECORD, ratingSaving: false, ratingFailed: false, tagSaving: false, tagFailed: false,
  ratingLayout: 'done+', isAdmin: false, adminLayout: null, windowWarnings: [], warningLayout: '',
  noteSignpost: null, noteTitle: null, noteOpen: false,
};
const HIDDEN = {
  showRating: false, myRating: null, ratingLayout: null,
};

describe('usePlaceBodyState — the whole return', () => {
  it.each([
    ['a past window with a record', {}, {}],
    ['no rating yet', { ratings: ratingsValue({ mine: new Map() }) }, { myRating: null, ratingLayout: 'grid' }],
    ['a record with no star', { ratings: ratingsValue({ mine: new Map([[KEY, { rating: null }]]) }) },
      { myRating: { rating: null }, ratingLayout: 'done' }],
    ['a save and a tag in flight', { ratings: ratingsValue({ saving: new Set([KEY]), tagSaving: new Set([KEY]) }) },
      { ratingSaving: true, tagSaving: true, ratingLayout: 'grid' }],
    ['a refused save and tag', { ratings: ratingsValue({ saveError: new Set([KEY]), tagSaveError: new Set([KEY]) }) },
      { ratingFailed: true, tagFailed: true, ratingLayout: 'grid!~' }],
    ['a refused tag alone', { ratings: ratingsValue({ tagSaveError: new Set([KEY]) }) },
      { tagFailed: true, ratingLayout: 'done~+' }],
    ['ratings with no tag sets', { ratings: ratingsValue({ tagSaving: undefined, tagSaveError: undefined }) }, {}],
    ['a Lite reader', { userRole: 'LITE_USER' }, { ratingLayout: 'lite+' }],
    ['a sunrise', { event: PAST_SUNRISE },
      { blockKey: `7|${PAST_SUNRISE.id}`, ratingKey: `7|${YESTERDAY}|SUNRISE`, myRating: null, ratingLayout: 'grid' }],
    ['no ratings', { ratings: null }, HIDDEN],
    ['a date not read', { ratings: ratingsValue({ covers: (d) => d !== YESTERDAY }) }, HIDDEN],
    ['no role', { userRole: null }, HIDDEN],
    ['a window not past', { event: { ...PAST, past: false } }, HIDDEN],
    ['a window still to come', { event: LIVE },
      { ...HIDDEN, blockKey: `7|${LIVE.id}`, ratingKey: `7|${TODAY}|SUNSET` }],
    ['a place with no time', { location: { ...PLACE, forecastsByDate: new Map() } }, HIDDEN],
    ['a place with no forecasts', { location: { ...PLACE, forecastsByDate: undefined } }, HIDDEN],
    ['a wildlife hide', { location: { ...PLACE, locationType: 'WILDLIFE' } }, { ...HIDDEN, isHide: true }],
    ['a place with a name and no id', { location: { ...PLACE, id: undefined } },
      { ...HIDDEN, locKey: 'Bamburgh', blockKey: `Bamburgh|${PAST.id}`, ratingKey: null }],
    ['a night', { event: { id: 'astro:x', kind: 'astro', date: YESTERDAY, past: true } },
      { ...HIDDEN, blockKey: '7|astro:x', ratingKey: null }],
    ['nothing at all', { location: null, event: null }, { ...HIDDEN, locKey: null, blockKey: 'null|', ratingKey: null }],
  ])('%s', async (_name, over, expected) => {
    const view = await render(args(over));
    expect(Object.keys(view.result.current)).toEqual(KEYS);
    expect(plain(view.result.current)).toStrictEqual({ ...BASE, ...expected });
  });

  it('shows nothing under a rewind', async () => {
    setRewind('2026-06-15T09:00:00Z');
    const view = await render(args());
    expect(view.result.current.showRating).toBe(false);
  });

  it('reads the clock again on each render', async () => {
    vi.setSystemTime(new Date(`${YESTERDAY}T20:30:00Z`));
    const props = args();
    const view = await render(props);
    expect(view.result.current.showRating).toBe(false);
    vi.setSystemTime(new Date(`${YESTERDAY}T20:41:00Z`));
    view.rerender({ ...props });
    expect(view.result.current.showRating).toBe(true);
  });

  it('asks the date cover only when there are ratings and a key', async () => {
    const covers = vi.fn(() => true);
    await render(args({ ratings: ratingsValue({ covers }) }));
    expect(covers).toHaveBeenCalledWith(YESTERDAY);
    covers.mockClear();
    await render(args({ event: null, ratings: ratingsValue({ covers }) }));
    expect(covers).not.toHaveBeenCalled();
  });
});

describe('usePlaceBodyState — the admin list', () => {
  const row = (seen) => ({ username: `u${seen}`, rating: 3, seen });

  it('asks on opening and states what the box holds', async () => {
    ratingServer(api, { all: { ratings: [row('MIST'), row(null), row('NOT_SEEN')] } });
    const view = await render(args({ userRole: 'ADMIN' }));
    expect(view.result.current.isAdmin).toBe(true);
    expect(view.result.current.adminLayout).toBe('c:-:0');
    expect(api.get).not.toHaveBeenCalled();
    await act(async () => { view.result.current.setAdminOpen(true); });
    expect(api.get.mock.calls).toEqual([[
      '/api/outcome/ratings/all', { params: { locationId: 7, date: YESTERDAY, eventType: 'SUNSET' } },
    ]]);
    expect(view.result.current.adminLayout).toBe('o:3:1');
  });

  it('says loading, then failed', async () => {
    let refuse;
    api.get.mockImplementation(() => new Promise((_ok, no) => { refuse = no; }));
    const view = await render(args({ userRole: 'ADMIN' }));
    await act(async () => { view.result.current.setAdminOpen(true); });
    expect(view.result.current.adminLayout).toBe('ol:-:0');
    await act(async () => { refuse(new Error('x')); });
    expect(view.result.current.adminLayout).toBe('of:-:0');
  });

  it.each(['PRO_USER', 'LITE_USER'])('never asks for %s', async (userRole) => {
    ratingServer(api);
    const view = await render(args({ userRole }));
    await act(async () => { view.result.current.setAdminOpen(true); });
    expect(api.get).not.toHaveBeenCalled();
    expect(view.result.current.adminLayout).toBeNull();
  });
});

describe('usePlaceBodyState — warnings', () => {
  const YELLOW = warning({
    warningId: 'y', validFrom: `${TODAY}T00:00:00Z`, validTo: `${TODAY}T23:00:00Z`, updated: true,
  });

  it('matches the live solar window and describes the strip', async () => {
    getWarnings.mockResolvedValue(response([YELLOW]));
    const view = await render(args({ event: LIVE }), WarningsProvider);
    expect(view.result.current.windowWarnings.map((w) => w.warningId)).toEqual(['y']);
    expect(view.result.current.warningLayout).toBe('f:yu');
  });

  it('falls back to the briefing slot instant when the place has no row', async () => {
    getWarnings.mockResolvedValue(response([YELLOW], { stale: true }));
    const bare = { ...PLACE, forecastsByDate: new Map() };
    const slotIndex = buildSlotIndex([{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ slots: [{ locationId: 7, locationName: 'Bamburgh', solarEventTime: `${TODAY}T20:10:00` }] }],
        unregioned: [],
      }],
    }]);
    const view = await render(args({ location: bare, event: LIVE, slotIndex }), WarningsProvider);
    expect(view.result.current.warningLayout).toBe('s:yu');
  });

  it('gives a past window none, though one covered it, and still says the feed is on', async () => {
    getWarnings.mockResolvedValue(response([warning({ ...YELLOW, validFrom: `${YESTERDAY}T00:00:00Z` })]));
    const view = await render(args({ event: PAST }), WarningsProvider);
    expect(view.result.current.windowWarnings).toEqual([]);
    expect(view.result.current.warningLayout).toBe('f:');
  });
});

describe('usePlaceBodyState — identity and resets', () => {
  it('keeps the setters, the slot list and the record across an idle render', async () => {
    const props = args({ userRole: 'ADMIN' });
    ratingServer(api, { mine: [served()] });
    const view = await render(props);
    const first = view.result.current;
    view.rerender({ ...props });
    const second = view.result.current;
    for (const key of ['setChanging', 'setAdminOpen', 'slotRatings', 'myRating']) expect(second[key]).toBe(first[key]);
  });

  it.each([
    ['place', { location: { ...PLACE, id: 8 } }],
    ['window', { event: PAST_SUNRISE }],
  ])('closes both flags during the render that changes the %s, under StrictMode', async (_name, next) => {
    const seen = [];
    const view = renderHook((p) => {
      const state = usePlaceBodyState(p);
      seen.push(`${state.blockKey} ${state.changing} ${state.adminOpen}`);
      return state;
    }, { initialProps: args(), wrapper: StrictMode });
    await act(async () => {
      view.result.current.setChanging(true);
      view.result.current.setAdminOpen(true);
    });
    seen.length = 0;
    view.rerender(args(next));
    expect(view.result.current.changing).toBe(false);
    expect(view.result.current.adminOpen).toBe(false);
    expect(seen.at(-1)).toBe(`${view.result.current.blockKey} false false`);
  });
});
