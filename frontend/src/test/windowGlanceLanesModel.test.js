/**
 * The pure steps behind {@code WindowGlanceLanes}: what to draw for a day, where the rows go, which edges and marks a
 * lane wears, and the words a screen reader is given. What breaks if these fail: a lane is drawn on a day it does not
 * cover, the warning rows overlap the topic rows, an edge is dotted on the wrong side, or a lane's spoken name
 * contradicts what a press does. Dates: 2026-12-05 is a Saturday, 2026-12-06 a Sunday.
 */
import { describe, it, expect } from 'vitest';
import {
  activeFooter, blockKey, cappedLanes, destination, footerLayout, isDecorated, laneEdges, layoutBlocks, longWeekday,
  creditLaneKey, desktopPlacement, shownWarningLanes, showsPeak, spokenTail, warningSpan, TOPIC_CAPS,
} from '../components/windowGlanceLanesModel.js';

const lane = (over = {}) => ({
  key: 'L', dates: ['2026-12-06'], startsBefore: false, endsAfter: false, ...over,
});

describe('longWeekday', () => {
  it('speaks the weekday in full for a date string', () => {
    expect(longWeekday('2026-12-06')).toBe('Sunday');
  });

  it('speaks the next date as Monday, whatever the zone', () => {
    expect(longWeekday('2026-12-07')).toBe('Monday');
  });
});

describe('destination', () => {
  const watched = (plan) => lane({ mapDoor: { eventType: 'SUNSET' }, target: 't', watched: { date: '2026-12-08', plan } });

  it('names the watched plan window and its best place for a watched route', () => {
    expect(destination(watched({ event: 'sunrise 07:54', best: { name: 'Bamburgh' } }), 'watched'))
      .toBe('opens the map on Tuesday sunrise at Bamburgh');
  });

  it('names only the window for a watched route whose plan has no best place', () => {
    expect(destination(watched({ event: 'sunset 15:40' }), 'watched')).toBe('opens the map on Tuesday sunset');
  });

  it('prints undefined for the event of a watched route with no plan, as the strip always did', () => {
    expect(destination(watched(null), 'watched')).toBe('opens the map on Tuesday undefined');
  });

  it('says the Map that evening for a sunset map door', () => {
    expect(destination(lane({ mapDoor: { eventType: 'SUNSET' } }))).toBe('opens the Map that evening');
  });

  it('says the Map that morning for any other map door event', () => {
    expect(destination(lane({ mapDoor: { eventType: 'SUNRISE' } }))).toBe('opens the Map that morning');
  });

  it('prefers the map door to the window target', () => {
    expect(destination(lane({ mapDoor: { eventType: 'SUNRISE' }, target: 't' }))).toBe('opens the Map that morning');
  });

  it('says that window on the map for a lane with only a target', () => {
    expect(destination(lane({ target: '2026-12-06:SUNRISE' }))).toBe('opens that window on the map');
  });

  it('returns null for a lane with no route', () => {
    expect(destination(lane())).toBeNull();
  });

  it('ignores a route other than watched', () => {
    expect(destination(lane({ target: 't' }), 'other')).toBe('opens that window on the map');
  });
});

describe('spokenTail on the desktop (date null)', () => {
  it('speaks a single-day lane as its weekday', () => {
    expect(spokenTail(lane(), null)).toBe(', Sunday');
  });

  it('speaks a multi-day lane as first to last', () => {
    expect(spokenTail(lane({ dates: ['2026-12-06', '2026-12-07', '2026-12-08'] }), null)).toBe(', Sunday to Tuesday');
  });

  it('opens with the peak day', () => {
    expect(spokenTail(lane({ peak: '2026-12-07' }), null)).toBe(', peak Monday, Sunday');
  });

  it('names the detail day only when the lane spans more than one day', () => {
    const multi = lane({ dates: ['2026-12-06', '2026-12-07'], detail: 'dawn', detailDate: '2026-12-07' });
    expect(spokenTail(multi, null)).toBe(', on Monday, Sunday to Monday');
    expect(spokenTail(lane({ detail: 'dawn', detailDate: '2026-12-06' }), null)).toBe(', Sunday');
  });

  it('names the detail day on a lane that is not drawn on it (a run broken by a full day)', () => {
    expect(spokenTail(lane({ detail: 'dawn', detailDate: '2026-12-07' }), null)).toBe(', on Monday, Sunday');
  });

  it('does not name a detail day when there is no detail', () => {
    expect(spokenTail(lane({ dates: ['2026-12-06', '2026-12-07'], detailDate: '2026-12-07' }), null))
      .toBe(', Sunday to Monday');
  });

  it('says began earlier and continues after for the edges', () => {
    expect(spokenTail(lane({ startsBefore: true, endsAfter: true }), null))
      .toBe(', Sunday, began earlier, continues after Sunday');
  });

  it('adds watching and then the destination last', () => {
    expect(spokenTail(lane({ target: 't' }), null, null, true))
      .toBe(', Sunday, watching, opens that window on the map');
  });

  it('uses the watched route for the destination', () => {
    const l = lane({ watched: { date: '2026-12-08', plan: { event: 'sunrise 07:54' } } });
    expect(spokenTail(l, null, 'watched', true)).toBe(', Sunday, watching, opens the map on Tuesday sunrise');
  });
});

describe('spokenTail on the phone (a date)', () => {
  const run = (over = {}) => lane({ dates: ['2026-12-06', '2026-12-07', '2026-12-08'], ...over });

  it('speaks the first day as the day alone, with where it goes on', () => {
    expect(spokenTail(run(), '2026-12-06')).toBe(', Sunday, continues to Tuesday');
  });

  it('speaks a middle day as continuing from the first and to the last', () => {
    expect(spokenTail(run(), '2026-12-07')).toBe(', Monday, continues from Sunday, continues to Tuesday');
  });

  it('speaks the last day as continuing from the first only', () => {
    expect(spokenTail(run(), '2026-12-08')).toBe(', Tuesday, continues from Sunday');
  });

  it('says began earlier on the first day of a lane that started before', () => {
    expect(spokenTail(run({ startsBefore: true }), '2026-12-06')).toBe(', Sunday, began earlier, continues to Tuesday');
  });

  it('says continues after on the last day of a lane that goes on', () => {
    expect(spokenTail(run({ endsAfter: true }), '2026-12-08'))
      .toBe(', Tuesday, continues from Sunday, continues after Tuesday');
  });

  it('does not repeat the edges on a middle day', () => {
    expect(spokenTail(run({ startsBefore: true, endsAfter: true }), '2026-12-07'))
      .toBe(', Monday, continues from Sunday, continues to Tuesday');
  });

  it('puts the peak and detail clauses before the day', () => {
    expect(spokenTail(run({ peak: '2026-12-07', detail: 'x', detailDate: '2026-12-08' }), '2026-12-07'))
      .toBe(', peak Monday, on Tuesday, Monday, continues from Sunday, continues to Tuesday');
  });
});

describe('shownWarningLanes', () => {
  const w = (key, level, dates = ['2026-12-06']) => ({ key, dates, warning: { level, warningId: key } });
  const yellow = w('y', 'YELLOW');
  const red = w('r', 'RED');
  const amber = w('a', 'AMBER');

  it('returns the very array it was given on the desktop, unsorted', () => {
    const all = [yellow, red, amber];
    expect(shownWarningLanes(all, null)).toBe(all);
    expect(all.map((l) => l.key)).toStrictEqual(['y', 'r', 'a']);
  });

  it('keeps the warnings covering the phone day, most severe first', () => {
    const elsewhere = w('e', 'RED', ['2026-12-07']);
    expect(shownWarningLanes([yellow, elsewhere, red, amber], '2026-12-06').map((l) => l.key))
      .toStrictEqual(['r', 'a', 'y']);
  });

  it('leaves the array it was given unmutated and keeps the input order of equally severe warnings', () => {
    const first = w('first', 'AMBER');
    const second = w('second', 'AMBER');
    const input = [yellow, first, red, second];
    const shown = shownWarningLanes(input, '2026-12-06');
    expect(input.map((l) => l.key)).toStrictEqual(['y', 'first', 'r', 'second']);
    expect(shown.map((l) => l.key)).toStrictEqual(['r', 'first', 'second', 'y']);
    expect(shown).not.toBe(input);
  });

  it('returns an empty array for a day no warning covers', () => {
    expect(shownWarningLanes([yellow], '2026-12-09')).toStrictEqual([]);
  });
});

describe('activeFooter', () => {
  const base = { attribution: 'a', href: 'h' };

  it('returns null for no footer', () => {
    expect(activeFooter(null)).toBeNull();
    expect(activeFooter(undefined)).toBeNull();
  });

  it('returns null for a footer with nothing to say', () => {
    expect(activeFooter({ ...base, showAttribution: false, stale: false })).toBeNull();
  });

  it('returns the footer itself when it shows the attribution', () => {
    const f = { ...base, showAttribution: true, stale: false };
    expect(activeFooter(f)).toBe(f);
  });

  it('returns the footer itself when it is stale', () => {
    const f = { ...base, showAttribution: false, stale: true };
    expect(activeFooter(f)).toBe(f);
  });
});

describe('laneEdges', () => {
  const run = (over = {}) => lane({ dates: ['2026-12-06', '2026-12-07', '2026-12-08'], ...over });

  it('passes the lane flags through on the desktop', () => {
    expect(laneEdges(run({ startsBefore: true, endsAfter: false }), null))
      .toStrictEqual({ startsBefore: true, endsAfter: false });
    expect(laneEdges(run({ startsBefore: false, endsAfter: true }), null))
      .toStrictEqual({ startsBefore: false, endsAfter: true });
  });

  it('fades the start on a phone day after the first, whatever the lane says', () => {
    expect(laneEdges(run(), '2026-12-07').startsBefore).toBe(true);
  });

  it('fades the start on the first phone day only when the lane began earlier', () => {
    expect(laneEdges(run(), '2026-12-06').startsBefore).toBe(false);
    expect(laneEdges(run({ startsBefore: true }), '2026-12-06').startsBefore).toBe(true);
  });

  it('fades the end only on the last phone day of a lane that goes on', () => {
    expect(laneEdges(run({ endsAfter: true }), '2026-12-08').endsAfter).toBe(true);
    expect(laneEdges(run({ endsAfter: true }), '2026-12-07').endsAfter).toBe(false);
    expect(laneEdges(run(), '2026-12-08').endsAfter).toBe(false);
  });
});

describe('isDecorated', () => {
  it('is false for a lane with no watched entry', () => {
    expect(isDecorated(lane(), null)).toBe(false);
    expect(isDecorated(lane({ watched: null }), '2026-12-06')).toBe(false);
  });

  it('is true on the desktop for any watched entry', () => {
    expect(isDecorated(lane({ watched: { date: '2026-12-09' } }), null)).toBe(true);
  });

  it('is true on a phone for an entry with no date of its own', () => {
    expect(isDecorated(lane({ watched: { date: null } }), '2026-12-06')).toBe(true);
    expect(isDecorated(lane({ watched: {} }), '2026-12-06')).toBe(true);
  });

  it('is true on a phone only on the entry date', () => {
    expect(isDecorated(lane({ watched: { date: '2026-12-06' } }), '2026-12-06')).toBe(true);
    expect(isDecorated(lane({ watched: { date: '2026-12-07' } }), '2026-12-06')).toBe(false);
  });
});

describe('showsPeak', () => {
  it('is false for a lane with no peak', () => {
    expect(showsPeak(lane({ peak: null }), null)).toBe(false);
    expect(showsPeak(lane({ peak: '' }), '2026-12-06')).toBe(false);
  });

  it('is true on the desktop only for a lane drawn on the peak\'s day', () => {
    expect(showsPeak(lane({ dates: ['2026-12-06', '2026-12-07'], peak: '2026-12-07' }), null)).toBe(true);
    expect(showsPeak(lane({ dates: ['2026-12-06'], peak: '2026-12-07' }), null)).toBe(false);
  });

  it('is true on a phone only on the peak day', () => {
    expect(showsPeak(lane({ peak: '2026-12-07' }), '2026-12-07')).toBe(true);
    expect(showsPeak(lane({ peak: '2026-12-07' }), '2026-12-06')).toBe(false);
  });
});

describe('warningSpan', () => {
  it('speaks the phone day alone', () => {
    expect(warningSpan(lane({ dates: ['2026-12-06', '2026-12-07'] }), '2026-12-07')).toBe('Monday');
  });

  it('speaks a one-day desktop warning as its weekday', () => {
    expect(warningSpan(lane(), null)).toBe('Sunday');
  });

  it('speaks a multi-day desktop warning as first to last', () => {
    expect(warningSpan(lane({ dates: ['2026-12-06', '2026-12-07', '2026-12-08'] }), null)).toBe('Sunday to Tuesday');
  });
});

describe('footerLayout', () => {
  const warn = (row, startCol, endCol) => ({ row, startCol, endCol });

  it('keeps the full width and the first row with no warning', () => {
    expect(footerLayout([])).toStrictEqual({ row: 1, start: 1, end: -1 });
  });

  it('sits under the warnings, from the first start to the last end', () => {
    expect(footerLayout([warn(1, 2, 3), warn(2, 4, 6)])).toStrictEqual({ row: 3, start: 2, end: 7 });
  });
});

const COLS = ['d1', 'd2', 'd3'];
const run = (key, dates, over = {}) => ({ key, dates, order: Number(key.slice(1)), ...over });
const one = (n, date = 'd1', over = {}) => run(`t${n}`, [date], over);

/** What each shown lane is, and on which days. */
const drawn = ({ shown }) => shown.map(({ lane, days }) => [lane.key, [...days]]);

describe('cappedLanes', () => {
  it('shows the first three in served order and counts the rest', () => {
    const lanes = [1, 2, 3, 4, 5].map((n) => one(n));
    const result = cappedLanes(lanes, ['d1'], new Set());
    expect(result.shown.map(({ lane }) => lane.key)).toEqual(['t1', 't2', 't3']);
    expect(result.more).toEqual([{ date: 'd1', col: 1, hidden: 2, open: false }]);
  });

  it('shows everything and says it is open once the day is opened', () => {
    const lanes = [1, 2, 3, 4, 5].map((n) => one(n));
    const { shown, more } = cappedLanes(lanes, ['d1'], new Set(['d1']));
    expect(shown).toHaveLength(5);
    expect(more).toEqual([{ date: 'd1', col: 1, hidden: 0, open: true }]);
  });

  it('draws no button for a day at or under the cap', () => {
    expect(cappedLanes([one(1), one(2), one(3)], ['d1'], new Set()).more).toEqual([]);
  });

  it('caps each day alone: a run hidden on a full day is still shown on the next', () => {
    const lanes = [one(1), one(2), one(3), run('t4', ['d1', 'd2']), one(5, 'd2')];
    const result = cappedLanes(lanes, ['d1', 'd2'], new Set());
    expect(drawn(result)).toEqual([
      ['t1', ['d1']], ['t2', ['d1']], ['t3', ['d1']], ['t4', ['d2']], ['t5', ['d2']],
    ]);
    expect(result.more.map((m) => [m.date, m.hidden])).toEqual([['d1', 1]]);
  });

  it('opening a day shows every lane that covers it, and changes no other day', () => {
    const lanes = [one(1), one(2), one(3), run('t4', ['d1', 'd2']), one(5, 'd2'), one(6, 'd2'), one(7, 'd2')];
    const closed = cappedLanes(lanes, ['d1', 'd2'], new Set());
    const opened = cappedLanes(lanes, ['d1', 'd2'], new Set(['d1']));
    expect(drawn(opened).find(([key]) => key === 't4')).toEqual(['t4', ['d1', 'd2']]);
    expect(opened.more.find((m) => m.date === 'd2')).toEqual(closed.more.find((m) => m.date === 'd2'));
    expect(opened.more.find((m) => m.date === 'd1')).toEqual({ date: 'd1', col: 1, hidden: 0, open: true });
  });

  it('never counts or hides a lane that wears the reader\'s watched mark', () => {
    const lanes = [one(1), one(2), one(3), one(4, 'd1', { watched: { date: 'd1' } })];
    const { shown, more } = cappedLanes(lanes, ['d1'], new Set());
    expect(shown.map(({ lane }) => lane.key)).toEqual(['t1', 't2', 't3', 't4']);
    expect(more).toEqual([]);
  });

  it('takes the cap it is given (two for a night)', () => {
    const lanes = [one(1), one(2), one(3)];
    expect(cappedLanes(lanes, ['d1'], new Set(), TOPIC_CAPS.night).shown).toHaveLength(2);
  });
});

describe('layoutBlocks', () => {
  const lanes = [
    one(1, 'd1', { night: true }), one(2, 'd1'), one(3, 'd2'),
  ];

  it('gives the day block before the night block, each with its own rows from one', () => {
    const blocks = layoutBlocks({ lanes, watched: [], columns: COLS, openKeys: new Set() });
    expect(blocks.map((b) => b.block)).toEqual(['day', 'night']);
    expect(blocks[0].lanes.map((l) => [l.key, l.row, l.startCol])).toEqual([['t2/d1', 1, 1], ['t3/d2', 1, 2]]);
    expect(blocks[1].lanes.map((l) => [l.key, l.row])).toEqual([['t1/d1', 1]]);
  });

  it('labels only the days with a lane under them', () => {
    const [day, night] = layoutBlocks({ lanes, watched: [], columns: COLS, openKeys: new Set() });
    expect(day.labels.map((l) => l.date)).toEqual(['d1', 'd2']);
    expect(night.labels.map((l) => l.date)).toEqual(['d1']);
  });

  it('labels a column a multi-day lane covers', () => {
    const [day] = layoutBlocks({
      lanes: [run('t1', ['d1', 'd2'])], watched: [], columns: COLS, openKeys: new Set(),
    });
    expect(day.labels.map((l) => l.date)).toEqual(['d1', 'd2']);
    expect(day.lanes[0]).toMatchObject({ startCol: 1, endCol: 2 });
  });

  it('draws nothing at all with no lanes', () => {
    expect(layoutBlocks({ lanes: [], watched: [], columns: COLS, openKeys: new Set() })).toEqual([]);
  });

  it('gives a watched lane the first row of the day block, and keeps it out of the cap', () => {
    const watched = [{ key: 'w', date: 'd1', dates: ['d1'] }];
    const many = [1, 2, 3, 4].map((n) => one(n));
    const [day] = layoutBlocks({ lanes: many, watched, columns: ['d1'], openKeys: new Set() });
    expect(day.lanes.map((l) => [l.key, l.row])).toEqual([['w', 1], ['t1/d1', 2], ['t2/d1', 3], ['t3/d1', 4]]);
    expect(day.more).toEqual([{ date: 'd1', col: 1, hidden: 1, open: false }]);
  });

  it('opens a block by its own key', () => {
    const many = [1, 2, 3, 4].map((n) => one(n));
    const openKeys = new Set([blockKey('d1', 'night')]);
    expect(layoutBlocks({ lanes: many, watched: [], columns: ['d1'], openKeys })[0].lanes).toHaveLength(3);
    const dayKeys = new Set([blockKey('d1', 'day')]);
    expect(layoutBlocks({ lanes: many, watched: [], columns: ['d1'], openKeys: dayKeys })[0].lanes).toHaveLength(4);
  });

  it('clips a run to the one column a phone draws', () => {
    const [day] = layoutBlocks({
      lanes: [run('t1', ['d1', 'd2'])], watched: [], columns: ['d2'], openKeys: new Set(), phone: true,
    });
    expect(day.lanes[0]).toMatchObject({ startCol: 1, endCol: 1, dates: ['d1', 'd2'] });
  });

  it('draws a run broken by a full day as two lanes, each keeping the edge where the run goes on', () => {
    const cols = ['d1', 'd2', 'd3'];
    const lanes = [one(1, 'd2'), one(2, 'd2'), one(3, 'd2'), run('t4', cols, { peak: 'd2' })];
    const [day] = layoutBlocks({ lanes, watched: [], columns: cols, openKeys: new Set() });
    const parts = day.lanes.filter((l) => l.key.startsWith('t4'));
    expect(parts.map((l) => [l.key, l.startCol, l.endCol, l.dates, l.startsBefore, l.endsAfter])).toEqual([
      ['t4/d1', 1, 1, ['d1'], false, true], ['t4/d3', 3, 3, ['d3'], true, false],
    ]);
    expect(parts.every((l) => !showsPeak(l, null))).toBe(true);
    expect(day.more).toEqual([{ date: 'd2', col: 2, hidden: 1, open: false }]);
    const open = layoutBlocks({
      lanes, watched: [], columns: cols, openKeys: new Set([blockKey('d2', 'day')]),
    })[0].lanes.filter((l) => l.key.startsWith('t4'));
    expect(open.map((l) => l.dates)).toEqual([cols]);
  });

  it('puts a run above a watched date, so no labelled day has an empty first row', () => {
    const cols = ['d1', 'd2', 'd3'];
    const watched = [{ key: 'w', date: 'd3', dates: ['d3'] }];
    const [day] = layoutBlocks({
      lanes: [run('t1', cols)], watched, columns: cols, openKeys: new Set(),
    });
    expect(day.lanes.map((l) => [l.key, l.row])).toEqual([['t1/d1', 1], ['w', 2]]);
    for (const { col } of day.labels) {
      expect(day.lanes.some((l) => l.row === 1 && l.startCol <= col && l.endCol >= col), `column ${col}`).toBe(true);
    }
  });
});

describe('layoutBlocks with Yellow warnings', () => {
  const COLS4 = ['d1', 'd2', 'd3', 'd4'];
  const warn = (key, startCol, endCol, row, over = {}) => ({
    key, startCol, endCol, row, dates: COLS4.slice(startCol - 1, endCol),
    warning: { warningId: key, level: 'YELLOW', ...over },
  });
  const day = (over) => layoutBlocks({
    lanes: [], watched: [], columns: COLS4, openKeys: new Set(), ...over,
  });
  const placed = (block) => block.lanes.map((l) => [l.key, l.row, l.startCol, l.endCol]);
  // Two overlapping runs: w1 over d1-d2 on row 1, w2 over d2-d3 on row 2.
  const overlapping = [warn('w1', 1, 2, 1), warn('w2', 2, 3, 2)];

  it('draws the day block for a warning alone, labelled on the days it covers, and no night block', () => {
    const blocks = day({ warnings: [warn('w1', 2, 3, 1)] });
    expect(blocks.map((b) => b.block)).toEqual(['day']);
    expect(blocks[0].labels.map((l) => [l.date, l.col])).toEqual([['d2', 2], ['d3', 3]]);
    expect(placed(blocks[0])).toEqual([['w1', 1, 2, 3]]);
  });

  it('puts nothing in a warned column above its warning, even where first fit would find a gap', () => {
    const [block] = day({ warnings: overlapping, lanes: [one(1, 'd3'), one(2, 'd1'), one(3, 'd4')] });
    // d3: w2 is on row 2, so its topic goes under it, not into the free cell on row 1. d1: under w1. d4: row 1.
    expect(placed(block)).toEqual([
      ['w1', 1, 1, 2], ['t3/d4', 1, 4, 4], ['t2/d1', 2, 1, 1], ['w2', 2, 2, 3], ['t1/d3', 3, 3, 3],
    ]);
  });

  it('pushes a run shared with a warned day below that warning without splitting it', () => {
    const [block] = day({ warnings: [warn('w1', 3, 3, 1)], lanes: [run('t1', ['d3', 'd4']), one(2, 'd4')] });
    expect(placed(block)).toEqual([['w1', 1, 3, 3], ['t2/d4', 1, 4, 4], ['t1/d3', 2, 3, 4]]);
  });

  it('puts a watched lane under the warning, never above it', () => {
    const [block] = day({ warnings: [warn('w1', 1, 1, 1)], watched: [{ key: 'w', date: 'd1', dates: ['d1'] }] });
    expect(placed(block)).toEqual([['w1', 1, 1, 1], ['w', 2, 1, 1]]);
  });

  it('never counts a warning against the cap, and never hides one', () => {
    const many = [1, 2, 3, 4].map((n) => one(n));
    const [block] = day({ warnings: [warn('w1', 1, 1, 1)], lanes: many, columns: ['d1'] });
    expect(block.lanes.map((l) => l.key)).toEqual(['w1', 't1/d1', 't2/d1', 't3/d1']);
    expect(block.more).toEqual([{ date: 'd1', col: 1, hidden: 1, open: false }]);
  });

  it('stacks a phone day\'s warnings from row one in severity order, in one column, keeping the whole run', () => {
    // Desktop rows and columns that must not reach the phone's one column.
    const warnings = [
      warn('low', 3, 4, 3, { impact: 1 }), warn('high', 2, 3, 2, { impact: 3 }),
    ];
    const [block] = day({
      warnings, columns: ['d3'], lanes: [one(1, 'd3')], phone: true,
    });
    expect(placed(block)).toEqual([['high', 1, 1, 1], ['low', 2, 1, 1], ['t1', 3, 1, 1]]);
    expect(block.lanes[0].dates).toEqual(['d2', 'd3']);
    expect(block.lanes[1].dates).toEqual(['d3', 'd4']);
  });

  it('gives the credit to the last lane by row, then column', () => {
    expect(creditLaneKey([])).toBeNull();
    expect(creditLaneKey([warn('a', 3, 3, 1), warn('b', 1, 1, 2), warn('c', 2, 2, 2)])).toBe('c');
  });
});

describe('desktopPlacement: nights under their own day', () => {
  const COLS3 = ['d1', 'd2', 'd3'];
  const warn = (key, startCol, endCol, row) => ({
    key, startCol, endCol, row, dates: COLS3.slice(startCol - 1, endCol), warning: { warningId: key, level: 'YELLOW' },
  });
  const night = (n, date = 'd1') => one(n, date, { key: `n${n}`, night: true });
  const place = ({ lanes = [], warnings = [], open = [], creditKey = null, watched = [] }) => desktopPlacement(
    layoutBlocks({
      lanes, watched, warnings, columns: COLS3, openKeys: new Set(open),
    }),
    creditKey,
  );
  const rows = (items) => items.map((l) => [l.key, l.row, l.rowSpan]);

  it('puts the labels on row 1 and the day lanes from row 2', () => {
    const { day, rows: total } = place({ lanes: [one(1), one(2), one(3, 'd2')] });
    expect(rows(day.lanes)).toEqual([['t1/d1', 2, 1], ['t3/d2', 2, 1], ['t2/d1', 3, 1]]);
    expect(total).toBe(3);
  });

  it('leaves an absorber row after a warned row, which the warning spans', () => {
    const { day, rows: total } = place({ warnings: [warn('w1', 1, 1, 1)], lanes: [one(1), one(2, 'd2'), one(3, 'd2')] });
    // d2: its second lane is block row 2, one row lower for the absorber under row 1.
    expect(rows(day.lanes)).toEqual([['w1', 2, 2], ['t2/d2', 2, 1], ['t1/d1', 4, 1], ['t3/d2', 4, 1]]);
    expect(total).toBe(4);
  });

  it('spans one warning per warned row: the credited one where it is on that row, else the first', () => {
    const warnings = [warn('a', 1, 1, 1), warn('b', 3, 3, 1)];
    expect(rows(place({ warnings }).day.lanes)).toEqual([['a', 2, 2], ['b', 2, 1]]);
    expect(rows(place({ warnings, creditKey: 'b' }).day.lanes)).toEqual([['a', 2, 1], ['b', 2, 2]]);
    expect(rows(place({ warnings, creditKey: 'elsewhere' }).day.lanes)).toEqual([['a', 2, 2], ['b', 2, 1]]);
  });

  it('gives each "+N more" the row after its own column, not after the longest', () => {
    const lanes = [1, 2, 3, 4].map((n) => one(n)).concat([5, 6, 7, 8].map((n) => one(n, 'd2')), [one(9, 'd3')]);
    const watched = [{ key: 'w', date: 'd1', dates: ['d1'] }];
    const { day, rows: total } = place({ lanes, watched });
    // d1 has a watched lane and three topics (rows 2 to 5), d2 three topics (rows 2 to 4).
    expect(day.more.map((m) => [m.col, m.row, m.toEnd])).toEqual([[1, 6, true], [2, 5, true]]);
    // Neither button makes an auto row: they run to the end of the grid.
    expect(total).toBe(5);
  });

  it('starts each night on the row after its own column, however long the others are', () => {
    const lanes = [one(1), one(2), one(3), one(4, 'd2'), night(1, 'd1'), night(2, 'd2')];
    const { stacks } = place({ lanes });
    expect(stacks.map((s) => [s.start, s.span, s.row])).toEqual([[1, 1, 5], [2, 1, 3]]);
  });

  it('starts a night on row 1 where its column has no day content, and only columns with a night get a stack', () => {
    const { stacks, rows: total } = place({ lanes: [one(1), one(2), night(1, 'd3')] });
    expect(stacks.map((s) => [s.start, s.row])).toEqual([[3, 1]]);
    expect(total).toBe(3);
    expect(place({ lanes: [night(1, 'd2')] })).toMatchObject({ rows: 1, day: null, stacks: [{ start: 2, row: 1 }] });
    expect(place({ lanes: [one(1)] }).stacks).toEqual([]);
  });

  it('counts the "+N more", and the absorber only for the warning that spans it', () => {
    const lanes = [1, 2, 3, 4].map((n) => one(n)).concat([night(1, 'd1'), night(2, 'd2'), night(3, 'd3')]);
    const { stacks } = place({
      lanes, warnings: [warn('a', 2, 2, 1), warn('b', 3, 3, 1)], creditKey: 'a',
    });
    // d1: three lanes on rows 2, 4 and 5 (the absorber row is between), its button on 6, where the night starts too.
    // d2 (the spanning warning, rows 2 and 3): row 4. d3 (a single-row warning): it ends at row 2, so row 3.
    expect(stacks.map((s) => [s.start, s.row, s.underMore])).toEqual([[1, 6, true], [2, 4, false], [3, 3, false]]);
  });

  it('runs an unjoined column\'s button to the end and starts its night on the same row, under it', () => {
    const lanes = [1, 2, 3, 4].map((n) => one(n, 'd1')).concat([night(1, 'd1'), night(2, 'd2')]);
    const { day, stacks, rows: total } = place({ lanes });
    expect(day.more.map((m) => [m.col, m.row, m.toEnd])).toEqual([[1, 5, true]]);
    expect(stacks.map((s) => [s.start, s.row, s.underMore])).toEqual([[1, 5, true], [2, 1, false]]);
    expect(total).toBe(4);
  });

  it('runs the button to the end in a column with no night', () => {
    const { day, stacks, rows: total } = place({ lanes: [1, 2, 3, 4].map((n) => one(n, 'd2')).concat([night(1, 'd1')]) });
    expect(day.more.map((m) => [m.col, m.row, m.toEnd])).toEqual([[2, 5, true]]);
    expect(stacks.map((s) => [s.start, s.underMore])).toEqual([[1, false]]);
    expect(total).toBe(4);
  });

  it('keeps a row of its own for a button in a column a night run joins, with the stack after it', () => {
    const lanes = [1, 2, 3, 4].map((n) => one(n, 'd2')).concat([{ ...run('n1', ['d2', 'd3']), night: true }]);
    const { day, stacks, rows: total } = place({ lanes });
    expect(day.more.map((m) => [m.col, m.row, m.toEnd])).toEqual([[2, 5, false]]);
    expect(stacks.map((s) => [s.start, s.span, s.row, s.underMore])).toEqual([[2, 2, 6, false]]);
    expect(total).toBe(5);
  });

  it('joins the columns a night run spans into one stack under the longest of them, columns relative to it', () => {
    const lanes = [
      one(1, 'd3'), one(2, 'd3'),
      run('n1', ['d2', 'd3']), night(2, 'd3'), night(3, 'd3'), night(4, 'd3'),
    ].map((l) => (l.key === 'n1' ? { ...l, night: true } : l));
    const { stacks } = place({ lanes, open: [] });
    expect(stacks).toHaveLength(1);
    const [stack] = stacks;
    expect([stack.start, stack.span, stack.row]).toEqual([2, 2, 4]);
    expect(stack.labels.map((l) => [l.date, l.col])).toEqual([['d2', 1], ['d3', 2]]);
    expect(stack.lanes.map((l) => [l.key, l.row, l.startCol, l.endCol])).toEqual([
      ['n1/d2', 2, 1, 2], ['n2/d3', 3, 2, 2],
    ]);
    // d3's button follows its own second lane.
    expect(stack.more.map((m) => [m.col, m.row, m.hidden])).toEqual([[2, 4, 2]]);
  });

  it('gives neighbouring nights that no run joins a stack each', () => {
    const { stacks } = place({ lanes: [night(1, 'd1'), night(2, 'd2')] });
    expect(stacks.map((s) => [s.start, s.span])).toEqual([[1, 1], [2, 1]]);
  });
});
