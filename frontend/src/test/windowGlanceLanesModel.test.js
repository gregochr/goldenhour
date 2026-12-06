/**
 * The pure steps behind {@code WindowGlanceLanes}: what to draw for a day, where the rows go, which edges and marks a
 * lane wears, and the words a screen reader is given. What breaks if these fail: a lane is drawn on a day it does not
 * cover, the warning rows overlap the topic rows, an edge is dotted on the wrong side, or a lane's spoken name
 * contradicts what a press does. Dates: 2026-12-05 is a Saturday, 2026-12-06 a Sunday.
 */
import { describe, it, expect } from 'vitest';
import {
  activeFooter, destination, isDecorated, laneEdges, laneLayout, longWeekday, shownTopicLanes, shownWarningLanes,
  shownWatchedLanes, showsPeak, spokenTail, warningSpan,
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
    expect(spokenTail(lane({ detail: 'dawn', detailDate: '2026-12-07' }), null)).toBe(', Sunday');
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

describe('shownTopicLanes', () => {
  const a = lane({ key: 'a', dates: ['2026-12-06'] });
  const b = lane({ key: 'b', dates: ['2026-12-06', '2026-12-07'] });

  it('returns the very array it was given on the desktop', () => {
    const all = [a, b];
    expect(shownTopicLanes(all, null)).toBe(all);
  });

  it('keeps the lanes covering the phone day, in order', () => {
    expect(shownTopicLanes([a, b], '2026-12-07')).toStrictEqual([b]);
    expect(shownTopicLanes([a, b], '2026-12-06')).toStrictEqual([a, b]);
  });

  it('returns an empty array for a day no lane covers', () => {
    expect(shownTopicLanes([a, b], '2026-12-09')).toStrictEqual([]);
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

describe('shownWatchedLanes', () => {
  const x = { key: 'x', date: '2026-12-06' };
  const y = { key: 'y', date: '2026-12-07' };

  it('returns the very array it was given on the desktop', () => {
    const all = [x, y];
    expect(shownWatchedLanes(all, null)).toBe(all);
  });

  it('keeps the watched lanes whose date is the phone day', () => {
    expect(shownWatchedLanes([x, y], '2026-12-07')).toStrictEqual([y]);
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

describe('laneLayout', () => {
  const warn = (row, startCol, endCol) => ({ row, startCol, endCol });
  const wat = (row) => ({ row });

  it('puts nothing above the topic lanes when there is nothing else', () => {
    expect(laneLayout([], [], null)).toStrictEqual({
      warningRows: 0, watchedOffset: 0, rowOffset: 0, footerStart: 1, footerEnd: -1,
    });
  });

  it('gives a stale-only footer one row and the full width', () => {
    expect(laneLayout([], [], { stale: true })).toStrictEqual({
      warningRows: 0, watchedOffset: 1, rowOffset: 1, footerStart: 1, footerEnd: -1,
    });
  });

  it('stacks warning rows, then the footer row, then the watched rows', () => {
    expect(laneLayout([warn(1, 2, 3), warn(2, 4, 6)], [wat(1), wat(2)], { stale: true })).toStrictEqual({
      warningRows: 2, watchedOffset: 3, rowOffset: 5, footerStart: 2, footerEnd: 7,
    });
  });

  it('adds no footer row without a footer', () => {
    expect(laneLayout([warn(3, 1, 1)], [wat(1)], null)).toStrictEqual({
      warningRows: 3, watchedOffset: 3, rowOffset: 4, footerStart: 1, footerEnd: 2,
    });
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

  it('is true on the desktop for any peak', () => {
    expect(showsPeak(lane({ peak: '2026-12-07' }), null)).toBe(true);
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
