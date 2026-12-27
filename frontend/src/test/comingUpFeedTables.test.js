import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The Coming up feed's module-level tables: the filter chips, the action-kind lists and the door names. The module is
 * loaded fresh in each test because a table is built once, at import, and a test that shares one load only ever sees
 * the table as the first import left it.
 */

const TODAY = '2026-08-09';

let FILTER_CHIPS;
let buildEntryView;
let chipCounts;
let chipCountsOf;

beforeEach(async () => {
  vi.resetModules();
  ({ FILTER_CHIPS, buildEntryView, chipCounts, chipCountsOf } = await import('../utils/comingUpFeed.js'));
});

/** A short coastal run, so it is chipped. */
const entry = (over = {}) => ({
  id: 'e',
  type: 'spring-tide',
  startDate: '2026-08-16',
  endDate: '2026-08-17',
  kind: 'ALMANAC',
  family: 'coastal',
  title: 'Run',
  facts: [],
  action: { label: 'Show coastal spots', kind: 'coastal-spots', date: '2026-08-16' },
  ...over,
});

/** The same entry stretched over the chip cap, so it keeps the single door. */
const longEntry = (kind, over = {}) => entry({
  startDate: '2026-09-01',
  endDate: '2026-11-30',
  action: { label: 'Show', kind, date: '2026-09-01' },
  ...over,
});

describe('FILTER_CHIPS', () => {
  it('is All plus the four families, each with the wire families it covers', () => {
    expect(FILTER_CHIPS).toEqual([
      { id: 'all', label: 'All', families: null },
      { id: 'coastal', label: 'Coastal', families: ['coastal'] },
      { id: 'night-sky', label: 'Night sky', families: ['night-sky'] },
      { id: 'sun-moon', label: 'Sun & moon', families: ['sun-moon', 'eclipse'] },
      { id: 'air-dust', label: 'Air & dust', families: ['air', 'dust'] },
    ]);
  });

  it('counts each chip from the served byFamily, with All as fixed plus forecast', () => {
    const counts = {
      fixed: 3, forecast: 2, byFamily: { coastal: 4, 'night-sky': 1, 'sun-moon': 2, eclipse: 1, air: 1, dust: 2 },
    };
    expect(chipCounts(counts).map((c) => [c.id, c.count])).toEqual([
      ['all', 5], ['coastal', 4], ['night-sky', 1], ['sun-moon', 3], ['air-dust', 3],
    ]);
  });

  it('counts each chip over a list by the same family membership as the list itself', () => {
    const entries = [
      entry({ id: 'a', family: 'coastal' }),
      entry({ id: 'b', family: 'eclipse' }),
      entry({ id: 'c', family: 'dust' }),
      entry({ id: 'd', family: 'air' }),
      entry({ id: 'e', family: 'night-sky' }),
    ];
    expect(chipCountsOf(entries).map((c) => [c.id, c.count])).toEqual([
      ['all', 5], ['coastal', 1], ['night-sky', 1], ['sun-moon', 1], ['air-dust', 2],
    ]);
  });
});

describe('the action kinds with a destination', () => {
  it.each(['plan', 'coastal-spots', 'dark-sky-spots'])('treats a long %s entry as an interactive card', (kind) => {
    const view = buildEntryView(longEntry(kind), TODAY, null, null);
    expect(view.dayChips).toBeNull();
    expect(view.interactive).toBe(true);
  });

  it('does not treat an action kind with no destination as interactive', () => {
    const view = buildEntryView(longEntry('somewhere-else'), TODAY, null, null);
    expect(view.interactive).toBe(false);
  });
});

describe('the map doors and the door names', () => {
  it('withholds a long Coastal spots door the reader holds no forecast for, and names it', () => {
    const view = buildEntryView(longEntry('coastal-spots'), TODAY, null, []);
    expect(view.actionWithheld).toBe(true);
    expect(view.interactive).toBe(false);
    expect(view.actionNote).toBe('Coastal spots: no forecast for 1 Sept');
  });

  it('withholds a long Dark-sky spots door the same way, with its own name', () => {
    const view = buildEntryView(longEntry('dark-sky-spots'), TODAY, null, []);
    expect(view.actionWithheld).toBe(true);
    expect(view.actionNote).toBe('Dark-sky spots: no forecast for 1 Sept');
  });

  it('never withholds a plan door: its destination is the tab, not a date', () => {
    const view = buildEntryView(longEntry('plan'), TODAY, null, []);
    expect(view.actionWithheld).toBe(false);
    expect(view.actionNote).toBeNull();
    expect(view.interactive).toBe(true);
  });
});

describe('the kinds that get a day-chip row', () => {
  it.each([
    ['coastal-spots', 'Coastal spots'],
    ['dark-sky-spots', 'Dark-sky spots'],
    ['plan', 'All spots'],
  ])('chips a short %s run and names its door %s', (kind, noun) => {
    const view = buildEntryView(entry({ action: { label: 'Show', kind, date: '2026-08-16' } }), TODAY, null, null);
    expect(view.dayChips.map((c) => c.date)).toEqual(['2026-08-16', '2026-08-17']);
    expect(view.doorNoun).toBe(noun);
  });

  it('gives a short run with an action kind that has no door no chips', () => {
    const view = buildEntryView(
      entry({ action: { label: 'Show', kind: 'somewhere-else', date: '2026-08-16' } }),
      TODAY, null, null,
    );
    expect(view.dayChips).toBeNull();
    expect(view.doorNoun).toBeNull();
  });
});
