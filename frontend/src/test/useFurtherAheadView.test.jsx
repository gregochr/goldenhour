/**
 * What the Further ahead section draws (`components/useFurtherAheadView.js`): the listed feed, the watches, the chips and
 * the one chronology, plus the remembered chip and the reader's open presses.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

let mockBriefing = {};
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  useWindowFirstBriefing: () => mockBriefing,
}));
const mockServed = {
  enabled: false, stale: false, lastCheckedAt: null, warnings: [], metOfficeUrl: '', attribution: '',
};
vi.mock('../context/WarningsContext.jsx', () => ({ useWarnings: () => mockServed }));

import useFurtherAheadView, { useChipFilter, useOpenOverrides } from '../components/useFurtherAheadView.js';
import { FURTHER_AHEAD_FILTER_KEY } from '../utils/furtherAheadFilter.js';
import { COMING_UP_OPEN_KEY } from '../utils/comingUpOpen.js';

const TODAY = '2026-11-03';
const METEOR = {
  id: 'meteor:2026-11-17', type: 'meteor', startDate: '2026-11-17', endDate: '2026-11-17', kind: 'ALMANAC', family: 'night-sky',
  title: 'Leonids', superlative: null, metric: null, prose: null, facts: [], threshold: null,
  action: { label: 'Show dark-sky spots', kind: 'dark-sky-spots', date: '2026-11-17' },
};
const TIDE = {
  id: 'spring-tide:2026-11-20', type: 'spring-tide', startDate: '2026-11-20', endDate: '2026-11-20', kind: 'ALMANAC',
  family: 'coastal', title: 'Spring tide', superlative: null, metric: null, prose: null, facts: [], threshold: null,
  action: { label: 'Show coastal spots', kind: 'coastal-spots', date: '2026-11-20' },
};
const FEED = {
  entries: [METEOR, TIDE],
  counts: { fixed: 2, forecast: 0, byFamily: { coastal: 1, 'night-sky': 1 } },
};
const favourites = (over = {}) => ({ status: 'ready', dates: [], ...over });

const view = (over = {}) => renderHook((props) => useFurtherAheadView(props), {
  initialProps: {
    wireEvents: FEED,
    graduatedIds: undefined,
    comingUpLastSeenDate: null,
    status: 'ready',
    todayStr: TODAY,
    forecastDates: null,
    locations: undefined,
    storedFilter: 'all',
    favourites: favourites(),
    ...over,
  },
}).result.current;

beforeEach(() => {
  mockBriefing = {};
  localStorage.clear();
  sessionStorage.clear();
});

describe('useFurtherAheadView', () => {
  it('lists every served entry in one month under All, with a chip per topic that has entries', () => {
    const result = view();
    expect(result.totalEntries).toBe(2);
    expect(result.visibleChips.map((c) => [c.id, c.count])).toEqual([['all', 2], ['coastal', 1], ['night-sky', 1]]);
    expect(result.activeFilter).toBe('all');
    expect(result.monthGroups.map((g) => [g.key, g.monthLabel, g.year])).toEqual([['2026-11', 'Nov', '2026']]);
    expect(result.monthGroups[0].items.map((i) => [i.type, i.view.id])).toEqual([
      ['entry', 'meteor:2026-11-17'], ['entry', 'spring-tide:2026-11-20'],
    ]);
    expect(result.unlisted).toEqual([]);
    expect(result.badge).toBeNull();
    expect(result.rowOrder).toEqual([
      { kind: 'entry', id: 'meteor:2026-11-17' }, { kind: 'entry', id: 'spring-tide:2026-11-20' },
    ]);
  });

  it('leaves out the entries This week already shows, and counts the chips from what is left', () => {
    const result = view({ graduatedIds: new Set(['meteor:2026-11-17']) });
    expect(result.totalEntries).toBe(1);
    expect(result.visibleChips.map((c) => [c.id, c.count])).toEqual([['all', 1], ['coastal', 1]]);
    expect(result.monthGroups[0].items.map((i) => i.view.id)).toEqual(['spring-tide:2026-11-20']);
  });

  it('narrows the list to the remembered chip', () => {
    const result = view({ storedFilter: 'coastal' });
    expect(result.activeFilter).toBe('coastal');
    expect(result.monthGroups[0].items.map((i) => i.view.id)).toEqual(['spring-tide:2026-11-20']);
  });

  it('reads a remembered chip that is not drawn as All', () => {
    const result = view({ storedFilter: 'air-dust' });
    expect(result.activeFilter).toBe('all');
    expect(result.monthGroups[0].items).toHaveLength(2);
  });

  it('keeps a watched entry under any filter', () => {
    const result = view({
      storedFilter: 'coastal', favourites: favourites({ dates: [{ key: 'meteor:2026-11-17' }] }),
    });
    expect(result.monthGroups[0].items.map((i) => i.view.id)).toEqual(['meteor:2026-11-17', 'spring-tide:2026-11-20']);
    expect(result.watchedKeysOf(METEOR)).toEqual(['meteor:2026-11-17']);
    expect(result.watchedKeysOf(TIDE)).toEqual([]);
  });

  it('adds a muted row for a watch the served feed does not name, in the order the page draws', () => {
    const result = view({ favourites: favourites({ dates: [{ key: 'equinox:2026-11-18' }] }) });
    expect(result.unlisted.map((row) => row.key)).toEqual(['equinox:2026-11-18']);
    expect(result.monthGroups[0].items.map((i) => (i.type === 'entry' ? i.view.id : i.row.key))).toEqual([
      'meteor:2026-11-17', 'equinox:2026-11-18', 'spring-tide:2026-11-20',
    ]);
    expect(result.rowOrder.map((row) => `${row.kind}:${row.id}`)).toEqual([
      'entry:meteor:2026-11-17', 'unlisted:equinox:2026-11-18', 'entry:spring-tide:2026-11-20',
    ]);
  });

  it('names no watch and no unlisted row until the favourites are ready', () => {
    const result = view({ favourites: favourites({ status: 'loading', dates: [{ key: 'meteor:2026-11-17' }] }) });
    expect(result.watchedKeysOf(METEOR)).toEqual([]);
    expect(result.unlisted).toEqual([]);
  });

  it('names no unlisted row until the feed is ready', () => {
    const result = view({ status: 'loading', favourites: favourites({ dates: [{ key: 'equinox:2026-11-18' }] }) });
    expect(result.unlisted).toEqual([]);
  });

  it('counts nothing and draws no month before the feed arrives', () => {
    const result = view({ wireEvents: null });
    expect(result.totalEntries).toBe(0);
    expect(result.visibleChips.map((c) => c.id)).toEqual(['all']);
    expect(result.monthGroups).toEqual([]);
    expect(result.rowOrder).toEqual([]);
  });

  it('puts the outside-your-picks line on a door entry for a reader with no picks, and the one door on the first', () => {
    mockBriefing = { allowedLocationIds: [] };
    const locations = [{ id: 1, name: 'Bamburgh', locationType: ['SEASCAPE'], bortleClass: 3 }];
    const result = view({ locations });
    expect(result.outsideFacts).toEqual({
      zeroPicks: true, rosterKnown: true, coastal: { roster: 1, allowed: 0 }, darkSky: { roster: 1, allowed: 0 },
    });
    expect([...result.outsideByEntry.byId.entries()]).toEqual([
      ['meteor:2026-11-17', {
        subject: 'darkSky', text: 'Choose your sub-regions in Settings to see ratings at dark-sky spots.',
      }],
      ['spring-tide:2026-11-20', {
        subject: 'coastal', text: 'Choose your sub-regions in Settings to see ratings at coastal spots.',
      }],
    ]);
    expect(result.outsideByEntry.doorId).toBe('meteor:2026-11-17');
  });

  it('draws no outside line for a reader the server did not shape', () => {
    const result = view({ locations: [{ id: 1, locationType: ['SEASCAPE'] }] });
    expect(result.outsideFacts).toBeNull();
    expect(result.outsideByEntry).toEqual({ byId: new Map(), doorId: null });
  });
});

describe('useFurtherAheadView when its inputs change', () => {
  const BASE = {
    wireEvents: FEED,
    graduatedIds: undefined,
    comingUpLastSeenDate: null,
    status: 'ready',
    todayStr: TODAY,
    forecastDates: null,
    locations: undefined,
    storedFilter: 'coastal',
    favourites: favourites(),
  };
  const mount = () => renderHook((props) => useFurtherAheadView(props), { initialProps: BASE });

  it('starts keeping an entry under the filter once the reader watches it', () => {
    const { result, rerender } = mount();
    expect(result.current.monthGroups[0].items.map((i) => i.view.id)).toEqual(['spring-tide:2026-11-20']);
    rerender({ ...BASE, favourites: favourites({ dates: [{ key: 'meteor:2026-11-17' }] }) });
    expect(result.current.monthGroups[0].items.map((i) => i.view.id)).toEqual(['meteor:2026-11-17', 'spring-tide:2026-11-20']);
  });

  it('puts the outside line on once the roster arrives', () => {
    mockBriefing = { allowedLocationIds: [] };
    const { result, rerender } = mount();
    expect(result.current.outsideFacts).toEqual({
      zeroPicks: true, rosterKnown: false, coastal: { roster: 0, allowed: 0 }, darkSky: { roster: 0, allowed: 0 },
    });
    rerender({ ...BASE, locations: [{ id: 1, locationType: ['SEASCAPE'], bortleClass: 3 }] });
    expect(result.current.outsideFacts).toEqual({
      zeroPicks: true, rosterKnown: true, coastal: { roster: 1, allowed: 0 }, darkSky: { roster: 1, allowed: 0 },
    });
  });

  it('follows the listed rows when an entry graduates to a lane', () => {
    const { result, rerender } = mount();
    expect(result.current.rowOrder).toEqual([{ kind: 'entry', id: 'spring-tide:2026-11-20' }]);
    rerender({ ...BASE, storedFilter: 'all' });
    expect(result.current.rowOrder).toEqual([
      { kind: 'entry', id: 'meteor:2026-11-17' }, { kind: 'entry', id: 'spring-tide:2026-11-20' },
    ]);
    rerender({ ...BASE, storedFilter: 'all', graduatedIds: new Set(['meteor:2026-11-17']) });
    expect(result.current.rowOrder).toEqual([{ kind: 'entry', id: 'spring-tide:2026-11-20' }]);
  });

  it('keeps a tide run among the listed rows when a lane carries it (runs never graduate)', () => {
    const { result, rerender } = mount();
    rerender({ ...BASE, storedFilter: 'all', graduatedIds: new Set(['spring-tide:2026-11-20']) });
    expect(result.current.rowOrder).toEqual([
      { kind: 'entry', id: 'meteor:2026-11-17' }, { kind: 'entry', id: 'spring-tide:2026-11-20' },
    ]);
  });
});

describe('useChipFilter', () => {
  it('starts on the remembered chip', () => {
    localStorage.setItem(FURTHER_AHEAD_FILTER_KEY, 'coastal');
    const { result } = renderHook(() => useChipFilter());
    expect(result.current.storedFilter).toBe('coastal');
  });

  it('starts on All when nothing is remembered', () => {
    const { result } = renderHook(() => useChipFilter());
    expect(result.current.storedFilter).toBe('all');
  });

  it('remembers a pressed chip and scrolls the section to its top', () => {
    const { result } = renderHook(() => useChipFilter());
    const scrollIntoView = vi.fn();
    result.current.sectionRef.current = { scrollIntoView };
    act(() => result.current.chooseFilter('night-sky'));
    expect(result.current.storedFilter).toBe('night-sky');
    expect(localStorage.getItem(FURTHER_AHEAD_FILTER_KEY)).toBe('night-sky');
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
  });

  it('still remembers the chip when there is no section to scroll', () => {
    const { result } = renderHook(() => useChipFilter());
    act(() => result.current.chooseFilter('coastal'));
    expect(result.current.storedFilter).toBe('coastal');
  });

  it('still remembers the chip when the section cannot scroll', () => {
    const { result } = renderHook(() => useChipFilter());
    result.current.sectionRef.current = {};
    act(() => result.current.chooseFilter('coastal'));
    expect(result.current.storedFilter).toBe('coastal');
  });
});

describe('useOpenOverrides', () => {
  it('starts with the presses stored for the session', () => {
    sessionStorage.setItem(COMING_UP_OPEN_KEY, JSON.stringify({ a: true }));
    const { result } = renderHook(() => useOpenOverrides());
    expect(result.current.openOverrides).toEqual({ a: true });
  });

  it('starts empty with nothing stored', () => {
    const { result } = renderHook(() => useOpenOverrides());
    expect(result.current.openOverrides).toEqual({});
  });

  it('keeps a press per entry and stores it for the session', () => {
    const { result } = renderHook(() => useOpenOverrides());
    act(() => result.current.setOpenFor('a', true));
    act(() => result.current.setOpenFor('b', false));
    act(() => result.current.setOpenFor('a', false));
    expect(result.current.openOverrides).toEqual({ a: false, b: false });
    expect(sessionStorage.getItem(COMING_UP_OPEN_KEY)).toBe('{"a":false,"b":false}');
  });
});
