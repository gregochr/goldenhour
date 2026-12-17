/**
 * The Further ahead section's view-model steps (`components/furtherAheadModel.js`): one case per branch, every
 * expected value written out by hand.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  activeFilterOf, chipBarProps, chipsOf, chipsShown, countsOf, emptyNoteShown, feedFor, nextRowAfterUnlisted,
  outsideByEntryFor, outsideDoorFor, rowOrderOf, totalEntriesOf, trimmedAnyOf, unlistedOf, visibleChipsOf,
  warningMapDoorFor, watchedIdsOf, watchedKeysOfEntry,
} from '../components/furtherAheadModel.js';

const TODAY = '2026-11-03';
const METEOR = {
  id: 'meteor:2026-11-17', type: 'meteor', startDate: '2026-11-17', endDate: '2026-11-17', family: 'night-sky',
};
const TIDE = {
  id: 'spring-tide:2026-11-20', type: 'spring-tide', startDate: '2026-11-20', endDate: '2026-11-22', family: 'coastal',
};
const SERVED = [METEOR, TIDE];

describe('fresh-load constants', () => {
  it('keeps the empty counts at zero for every field', async () => {
    // The object is module-level, so a fresh import is what reads it as written.
    vi.resetModules();
    const fresh = await import('../components/furtherAheadModel.js');
    expect(fresh.EMPTY_COUNTS).toEqual({ fixed: 0, forecast: 0, byFamily: {} });
  });
});

describe('warningMapDoorFor', () => {
  it('withholds the door when the forecast is known to be empty', () => {
    expect(warningMapDoorFor(vi.fn(), [], TODAY)).toBeUndefined();
  });

  it('withholds the door when the map door is missing, null or undefined', () => {
    expect(warningMapDoorFor(undefined, null, TODAY)).toBeUndefined();
    expect(warningMapDoorFor(null, ['2026-11-04'], TODAY)).toBeUndefined();
  });

  it('draws the door when the forecast dates are not known yet', () => {
    expect(typeof warningMapDoorFor(vi.fn(), null, TODAY)).toBe('function');
    expect(typeof warningMapDoorFor(vi.fn(), undefined, TODAY)).toBe('function');
  });

  it('draws the door when the forecast has dates', () => {
    expect(typeof warningMapDoorFor(vi.fn(), ['2026-11-04'], TODAY)).toBe('function');
  });

  it('opens the map on the warning start day at sunset, with a null region by default', () => {
    const onShowOnMap = vi.fn();
    warningMapDoorFor(onShowOnMap, null, TODAY)({ warningId: 'w1', validFrom: '2026-11-05T10:00:00Z' });
    expect(onShowOnMap).toHaveBeenCalledTimes(1);
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'warning', date: '2026-11-05', eventType: 'SUNSET', warningId: 'w1', regionId: null,
    });
  });

  it('passes a region id through, zero included', () => {
    const onShowOnMap = vi.fn();
    const door = warningMapDoorFor(onShowOnMap, null, TODAY);
    door({ warningId: 'w1', validFrom: '2026-11-05T10:00:00Z' }, 7);
    door({ warningId: 'w1', validFrom: '2026-11-05T10:00:00Z' }, 0);
    expect(onShowOnMap.mock.calls[0][0].regionId).toBe(7);
    expect(onShowOnMap.mock.calls[1][0].regionId).toBe(0);
  });

  it('clamps a warning that began before today to today', () => {
    const onShowOnMap = vi.fn();
    warningMapDoorFor(onShowOnMap, null, TODAY)({ warningId: 'w2', validFrom: '2026-10-01T10:00:00Z' }, null);
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'warning', date: '2026-11-03', eventType: 'SUNSET', warningId: 'w2', regionId: null,
    });
  });
});

describe('watchedKeysOfEntry', () => {
  const DATES = [{ key: 'meteor:2026-11-17' }];

  it('is empty until the favourites are ready, whatever the dates say', () => {
    expect(watchedKeysOfEntry(false, DATES, METEOR, SERVED)).toEqual([]);
  });

  it('names the watch bound to the entry once ready', () => {
    expect(watchedKeysOfEntry(true, DATES, METEOR, SERVED)).toEqual(['meteor:2026-11-17']);
  });

  it('is empty for an entry no watch is bound to', () => {
    expect(watchedKeysOfEntry(true, DATES, TIDE, SERVED)).toEqual([]);
  });
});

describe('unlistedOf', () => {
  const DATES = [{ key: 'equinox:2026-11-20' }];
  const EXPECTED = [{
    key: 'equinox:2026-11-20', title: 'Equinox', name: 'Equinox, 20 Nov', date: '2026-11-20', dateText: 'Fri 20 Nov',
  }];

  it('is empty until the favourites are ready', () => {
    expect(unlistedOf(false, 'ready', DATES, { entries: [] }, TODAY)).toEqual([]);
  });

  it('is empty until the feed has answered', () => {
    expect(unlistedOf(true, 'loading', DATES, { entries: [] }, TODAY)).toEqual([]);
  });

  it('lists a watch the served feed does not name', () => {
    expect(unlistedOf(true, 'ready', DATES, { entries: [] }, TODAY)).toEqual(EXPECTED);
  });

  it('reads the served entries, so an entry that holds the watch leaves it out', () => {
    const entry = { ...METEOR, id: 'e', type: 'equinox', startDate: '2026-11-20', endDate: '2026-11-20' };
    expect(unlistedOf(true, 'ready', DATES, { entries: [entry] }, TODAY)).toEqual([]);
  });

  it('names nothing unlisted while the feed has not arrived at all', () => {
    expect(unlistedOf(true, 'ready', DATES, null, TODAY)).toEqual([]);
  });
});

describe('watchedIdsOf', () => {
  const keysOf = (entry) => (entry.id === METEOR.id ? ['meteor:2026-11-17'] : []);

  it('collects the ids of the watched entries', () => {
    expect(watchedIdsOf(SERVED, keysOf)).toEqual(new Set(['meteor:2026-11-17']));
  });

  it('is empty when nothing is watched', () => {
    expect(watchedIdsOf(SERVED, () => [])).toEqual(new Set());
  });

  it('is empty before the list is an array', () => {
    expect(watchedIdsOf(undefined, keysOf)).toEqual(new Set());
    expect(watchedIdsOf(null, keysOf)).toEqual(new Set());
    expect(watchedIdsOf(undefined, () => ['any'])).toEqual(new Set());
  });
});

describe('trimmedAnyOf, countsOf and totalEntriesOf', () => {
  it('is true when the listed array is shorter than the served one', () => {
    expect(trimmedAnyOf({ entries: SERVED }, [METEOR])).toBe(true);
  });

  it('is false when nothing was taken out', () => {
    expect(trimmedAnyOf({ entries: SERVED }, SERVED)).toBe(false);
  });

  it('is false when the served feed has no entries array', () => {
    expect(trimmedAnyOf({}, [METEOR])).toBe(false);
    expect(trimmedAnyOf(null, undefined)).toBe(false);
  });

  it('reads the served counts as they are', () => {
    const counts = { fixed: 2, forecast: 1, byFamily: { coastal: 1 } };
    expect(countsOf({ counts })).toBe(counts);
  });

  it('falls back to zeros when the payload carries no counts', () => {
    expect(countsOf({ entries: [] })).toEqual({ fixed: 0, forecast: 0, byFamily: {} });
    expect(countsOf(null)).toEqual({ fixed: 0, forecast: 0, byFamily: {} });
  });

  it('counts the listed entries, zero before they arrive', () => {
    expect(totalEntriesOf(SERVED)).toBe(2);
    expect(totalEntriesOf(undefined)).toBe(0);
    expect(totalEntriesOf(null)).toBe(0);
  });
});

describe('chipsOf', () => {
  it('counts the chips from the served counts when nothing was taken out', () => {
    const counts = { fixed: 2, forecast: 1, byFamily: { coastal: 2, 'night-sky': 1, eclipse: 1 } };
    expect(chipsOf(false, [], counts)).toEqual([
      { id: 'all', label: 'All', count: 3 },
      { id: 'coastal', label: 'Coastal', count: 2 },
      { id: 'night-sky', label: 'Night sky', count: 1 },
      { id: 'sun-moon', label: 'Sun & moon', count: 1 },
      { id: 'air-dust', label: 'Air & dust', count: 0 },
    ]);
  });

  it('counts the chips from the listed entries when some were taken out', () => {
    const counts = { fixed: 9, forecast: 9, byFamily: { coastal: 9 } };
    expect(chipsOf(true, SERVED, counts)).toEqual([
      { id: 'all', label: 'All', count: 2 },
      { id: 'coastal', label: 'Coastal', count: 1 },
      { id: 'night-sky', label: 'Night sky', count: 1 },
      { id: 'sun-moon', label: 'Sun & moon', count: 0 },
      { id: 'air-dust', label: 'Air & dust', count: 0 },
    ]);
  });
});

describe('visibleChipsOf and activeFilterOf', () => {
  const CHIPS = [
    { id: 'all', label: 'All', count: 0 },
    { id: 'coastal', label: 'Coastal', count: 2 },
    { id: 'night-sky', label: 'Night sky', count: 0 },
  ];

  it('keeps All even at zero, and every chip with a count', () => {
    expect(visibleChipsOf(CHIPS)).toEqual([CHIPS[0], CHIPS[1]]);
  });

  it('drops a chip with nothing behind it', () => {
    expect(visibleChipsOf([CHIPS[2]])).toEqual([]);
  });

  it('keeps a remembered filter whose chip is drawn', () => {
    expect(activeFilterOf([CHIPS[0], CHIPS[1]], 'coastal')).toBe('coastal');
  });

  it('reads a remembered filter whose chip is not drawn as All', () => {
    expect(activeFilterOf([CHIPS[0], CHIPS[1]], 'night-sky')).toBe('all');
  });

  it('reads an unknown or missing filter as All', () => {
    expect(activeFilterOf([CHIPS[0]], undefined)).toBe('all');
    expect(activeFilterOf([], 'coastal')).toBe('all');
  });
});

describe('chipsShown and emptyNoteShown', () => {
  it('shows the chips only when ready with a list behind them', () => {
    expect(chipsShown('ready', 1)).toBe(true);
    expect(chipsShown('ready', 0)).toBe(false);
    expect(chipsShown('loading', 3)).toBe(false);
    expect(chipsShown('error', 3)).toBe(false);
    expect(chipsShown('idle', 3)).toBe(false);
  });

  it('shows the empty note only when ready, with no entries and no unlisted watches', () => {
    expect(emptyNoteShown('ready', 0, [])).toBe(true);
    expect(emptyNoteShown('ready', 1, [])).toBe(false);
    expect(emptyNoteShown('ready', 0, [{ key: 'k' }])).toBe(false);
    expect(emptyNoteShown('loading', 0, [])).toBe(false);
    expect(emptyNoteShown('error', 0, [])).toBe(false);
  });
});

describe('outsideByEntryFor and outsideDoorFor', () => {
  const FACTS = {
    zeroPicks: false, rosterKnown: true, coastal: { roster: 2, allowed: 0 }, darkSky: { roster: 1, allowed: 1 },
  };
  const COASTAL_LINE = 'None of your sub-regions are on the coast. These days open the map with coastal spots shown outside your sub-regions.';
  const COASTAL_SINGLE = 'None of your sub-regions are on the coast. This day opens the map with coastal spots shown outside your sub-regions.';
  const entry = (id, kind, over = {}) => ({ id, action: { kind }, ...over });

  it('draws nothing on a body the server did not shape', () => {
    const result = outsideByEntryFor(null, 'ready', [entry('a', 'coastal-spots')]);
    expect(result).toEqual({ byId: new Map(), doorId: null });
  });

  it('draws nothing until the feed is ready', () => {
    const result = outsideByEntryFor(FACTS, 'loading', [entry('a', 'coastal-spots')]);
    expect(result).toEqual({ byId: new Map(), doorId: null });
  });

  it('puts the line on each entry that has a door and the one door on the first', () => {
    const result = outsideByEntryFor(FACTS, 'ready', [
      entry('a', 'coastal-spots'), entry('b', 'plan'), entry('c', 'coastal-spots'),
    ]);
    expect([...result.byId.entries()]).toEqual([
      ['a', { subject: 'coastal', text: COASTAL_LINE }],
      ['c', { subject: 'coastal', text: COASTAL_LINE }],
    ]);
    expect(result.doorId).toBe('a');
  });

  it('words a one-day entry in the singular', () => {
    const result = outsideByEntryFor(FACTS, 'ready', [entry('a', 'coastal-spots', { dayChips: [{}] })]);
    expect(result.byId.get('a')).toEqual({ subject: 'coastal', text: COASTAL_SINGLE });
  });

  it('words a several-day entry in the plural', () => {
    const result = outsideByEntryFor(FACTS, 'ready', [entry('a', 'coastal-spots', { dayChips: [{}, {}] })]);
    expect(result.byId.get('a').text).toBe(COASTAL_LINE);
  });

  it('skips an entry whose reader holds a matching place', () => {
    const result = outsideByEntryFor(FACTS, 'ready', [entry('a', 'dark-sky-spots')]);
    expect(result).toEqual({ byId: new Map(), doorId: null });
  });

  it('puts the door on the first entry that has a line even when an earlier entry has none', () => {
    const result = outsideByEntryFor(FACTS, 'ready', [entry('a', 'dark-sky-spots'), entry('b', 'coastal-spots')]);
    expect(result.doorId).toBe('b');
  });

  it('gives the door its subject, roster count and zero-picks flag on the first entry only', () => {
    const outside = { subject: 'coastal', text: COASTAL_LINE };
    expect(outsideDoorFor(outside, 'a', 'a', FACTS)).toEqual({ subject: 'coastal', count: 2, zeroPicks: false });
    expect(outsideDoorFor(outside, 'c', 'a', FACTS)).toBeNull();
  });

  it('gives no door to an entry with no line', () => {
    expect(outsideDoorFor(undefined, 'a', 'a', FACTS)).toBeNull();
  });

  it('reads the dark-sky roster for a dark-sky subject', () => {
    const outside = { subject: 'darkSky', text: 'x' };
    expect(outsideDoorFor(outside, 'a', 'a', { ...FACTS, zeroPicks: true })).toEqual({
      subject: 'darkSky', count: 1, zeroPicks: true,
    });
  });
});

describe('rowOrderOf and nextRowAfterUnlisted', () => {
  const GROUPS = [
    { items: [{ type: 'entry', view: { id: 'a' } }, { type: 'unlisted', row: { key: 'k1' } }] },
    { items: [{ type: 'entry', view: { id: 'b' } }, { type: 'unlisted', row: { key: 'k2' } }] },
  ];
  const ORDER = [
    { kind: 'entry', id: 'a' }, { kind: 'unlisted', id: 'k1' }, { kind: 'entry', id: 'b' }, { kind: 'unlisted', id: 'k2' },
  ];

  it('lists every row across the months in the order the page draws them', () => {
    expect(rowOrderOf(GROUPS)).toEqual(ORDER);
  });

  it('is empty for no months', () => {
    expect(rowOrderOf([])).toEqual([]);
  });

  it('names the row after an unlisted row', () => {
    expect(nextRowAfterUnlisted(ORDER, 'k1')).toEqual({ kind: 'entry', id: 'b' });
  });

  it('names no row after the last one', () => {
    expect(nextRowAfterUnlisted(ORDER, 'k2')).toBeNull();
  });

  it('names no row for a key that is not drawn', () => {
    expect(nextRowAfterUnlisted(ORDER, 'nope')).toBeNull();
  });

  it('does not take an entry row for an unlisted one that shares its id', () => {
    expect(nextRowAfterUnlisted([{ kind: 'entry', id: 'x' }, { kind: 'entry', id: 'y' }], 'x')).toBeNull();
  });
});

describe('chipBarProps and feedFor', () => {
  it('forwards the chips, the filter and the handlers under the names the bar reads', () => {
    const view = { visibleChips: [{ id: 'all' }], activeFilter: 'all' };
    const focus = { allChipRef: { current: null }, onChipFocus: () => 1, onChipBlur: () => 2 };
    const choose = () => 3;
    const bar = chipBarProps(view, focus, choose);
    expect(Object.keys(bar)).toEqual(['visibleChips', 'activeFilter', 'allChipRef', 'onChipFocus', 'onChipBlur', 'onChoose']);
    expect(bar.visibleChips).toBe(view.visibleChips);
    expect(bar.activeFilter).toBe('all');
    expect(bar.allChipRef).toBe(focus.allChipRef);
    expect(bar.onChipFocus).toBe(focus.onChipFocus);
    expect(bar.onChipBlur).toBe(focus.onChipBlur);
    expect(bar.onChoose).toBe(choose);
  });

  it('builds the feed an entry row reads, and an entry opens by its watch or the reader press', () => {
    const view = {
      outsideByEntry: { byId: new Map(), doorId: null },
      outsideFacts: null,
      watchedKeysOf: (entry) => (entry.id === 'w' ? ['k'] : []),
    };
    const open = { openOverrides: { p: true }, setOpenFor: () => {} };
    const doors = {
      onGoToPlan: () => {}, onShowOnMap: () => {}, locations: [{ id: 1 }], warningMapDoor: undefined, todayStr: TODAY,
    };
    const oweFocus = () => {};
    const feed = feedFor({
      view, oweFocus, open, doors,
    });
    expect(Object.keys(feed)).toEqual([
      'outsideByEntry', 'outsideFacts', 'watchedKeysOf', 'entryOpen', 'setOpenFor', 'oweFocus', 'onGoToPlan',
      'onShowOnMap', 'locations', 'warningMapDoor', 'todayStr', 'split', 'selectedId', 'select',
    ]);
    expect(feed.split).toBe(false);
    expect(feed.selectedId).toBeNull();
    expect(feed.outsideByEntry).toBe(view.outsideByEntry);
    expect(feed.outsideFacts).toBeNull();
    expect(feed.watchedKeysOf).toBe(view.watchedKeysOf);
    expect(feed.setOpenFor).toBe(open.setOpenFor);
    expect(feed.oweFocus).toBe(oweFocus);
    expect(feed.onGoToPlan).toBe(doors.onGoToPlan);
    expect(feed.onShowOnMap).toBe(doors.onShowOnMap);
    expect(feed.locations).toBe(doors.locations);
    expect(feed.warningMapDoor).toBeUndefined();
    expect(feed.todayStr).toBe(TODAY);
    expect(feed.entryOpen({ id: 'p' })).toBe(true);
    expect(feed.entryOpen({ id: 'w' })).toBe(true);
    expect(feed.entryOpen({ id: 'z' })).toBe(false);
  });
});
