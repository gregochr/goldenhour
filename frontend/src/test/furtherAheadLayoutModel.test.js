import { describe, it, expect } from 'vitest';
import {
  entryContextOf, entryViewsOf, monthBarOf, selectedEntryIdOf,
} from '../components/furtherAheadModel.js';

/** Fell F5h (D12): the month bar's chips, the desktop selection and the shared entry context. */

const group = (key, monthLabel, ids, extra = []) => ({
  key,
  monthLabel,
  year: key.slice(0, 4),
  items: [
    ...ids.map((id) => ({ type: 'entry', view: { id }, date: `${key}-01` })),
    ...extra.map((row) => ({ type: 'unlisted', row, date: `${key}-02` })),
  ],
});

const GROUPS = [
  group('2026-12', 'December', ['a', 'b', 'c']),
  group('2027-01', 'January', ['d', 'e'], [{ key: 'k' }]),
  group('2027-02', 'February', ['f']),
];

describe('monthBarOf', () => {
  it('draws one chip per month with rows: three letters, the full name and the row count', () => {
    expect(monthBarOf(GROUPS)).toEqual([
      { key: '2026-12', label: 'Dec', fullLabel: 'December 2026', count: 3 },
      { key: '2027-01', label: 'Jan', fullLabel: 'January 2027', count: 3 },
      { key: '2027-02', label: 'Feb', fullLabel: 'February 2027', count: 1 },
    ]);
  });

  it('counts a month that holds only an unlisted watch', () => {
    const only = [GROUPS[0], group('2027-03', 'March', [], [{ key: 'z' }])];
    expect(monthBarOf(only).map((chip) => chip.count)).toEqual([3, 1]);
  });

  it('has no chips for fewer than two months, or when nothing was drawn', () => {
    expect(monthBarOf([GROUPS[0]])).toEqual([]);
    expect(monthBarOf([])).toEqual([]);
    expect(monthBarOf(null)).toEqual([]);
  });
});

describe('entryViewsOf', () => {
  it('lists the entry views in drawn order and skips unlisted watches', () => {
    expect(entryViewsOf(GROUPS).map((view) => view.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
});

describe('selectedEntryIdOf', () => {
  const none = () => [];
  const watching = (...ids) => (entry) => (ids.includes(entry.id) ? ['key'] : []);

  it('selects the first row when nothing is watched and nothing was picked', () => {
    expect(selectedEntryIdOf(GROUPS, none, null)).toBe('a');
  });

  it('selects the first WATCHED row on arrival, in date order', () => {
    expect(selectedEntryIdOf(GROUPS, watching('e', 'd'), null)).toBe('d');
  });

  it('keeps the reader\'s pick while that row is still drawn', () => {
    expect(selectedEntryIdOf(GROUPS, watching('d'), 'f')).toBe('f');
  });

  it('falls back to the default when the pick is no longer drawn', () => {
    expect(selectedEntryIdOf(GROUPS, watching('d'), 'gone')).toBe('d');
  });

  it('is null when no entry is drawn (an empty month list, or unlisted watches alone)', () => {
    expect(selectedEntryIdOf([], none, null)).toBeNull();
    expect(selectedEntryIdOf([group('2027-03', 'March', [], [{ key: 'z' }])], none, null)).toBeNull();
  });
});

describe('entryContextOf', () => {
  it('reads the watch keys, the open state and the outside line and door for one entry', () => {
    const feed = {
      watchedKeysOf: () => ['k'],
      entryOpen: () => true,
      outsideByEntry: { byId: new Map([['a', { subject: 'coastal', text: 'Outside your places' }]]), doorId: 'a' },
      outsideFacts: { coastal: { roster: 4 }, zeroPicks: false },
    };
    expect(entryContextOf({ id: 'a' }, feed)).toEqual({
      watchedKeys: ['k'],
      open: true,
      outsideLine: 'Outside your places',
      outsideDoor: { subject: 'coastal', count: 4, zeroPicks: false },
    });
  });

  it('has no line or door for an entry outside the picks logic', () => {
    const feed = {
      watchedKeysOf: () => [],
      entryOpen: () => false,
      outsideByEntry: { byId: new Map(), doorId: null },
      outsideFacts: null,
    };
    expect(entryContextOf({ id: 'a' }, feed)).toEqual({
      watchedKeys: [], open: false, outsideLine: null, outsideDoor: null,
    });
  });
});
