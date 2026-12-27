/**
 * `hooks/outcomeRatingsModel.js` — the pure steps behind `useOutcomeRatings`: keys, entries, the merge
 * of a read with local writes, the optimistic / stored / rolled-back `mine` maps, the set toggle and the
 * two date-coverage questions. Every expected value is written out by hand.
 */
import { describe, it, expect } from 'vitest';
import {
  coversDate, entriesFromRows, entry, keepLocalWrites, optimisticMine, rolledBackMine, rowKey,
  settledSeen, starSeen, storedMine, toggledSet, wasReadDate,
} from '../hooks/outcomeRatingsModel.js';

describe('rowKey', () => {
  it('joins location, date and event type with pipes', () => {
    expect(rowKey(7, '2026-06-14', 'SUNSET')).toBe('7|2026-06-14|SUNSET');
  });

  it('writes a string id exactly as a number id', () => {
    expect(rowKey('7', '2026-06-14', 'SUNRISE')).toBe('7|2026-06-14|SUNRISE');
  });
});

describe('entry', () => {
  it('carries the seen tag when there is one', () => {
    expect(entry(4, '2026-06-14T20:00:00Z', 'GOOD')).toStrictEqual({
      rating: 4, updatedAt: '2026-06-14T20:00:00Z', seen: 'GOOD',
    });
  });

  it('leaves the seen key out when the tag is null', () => {
    expect(entry(4, 'u', null)).toStrictEqual({ rating: 4, updatedAt: 'u' });
  });

  it('leaves the seen key out when the tag is undefined', () => {
    expect(entry(null, null, undefined)).toStrictEqual({ rating: null, updatedAt: null });
  });

  it('leaves the seen key out when the tag is an empty string', () => {
    expect(entry(2, 'u', '')).toStrictEqual({ rating: 2, updatedAt: 'u' });
  });
});

describe('settledSeen', () => {
  it('takes a tag sent as it stands', () => {
    expect(settledSeen('OLD', 3, 'NEW')).toBe('NEW');
  });

  it('takes an explicit null as it stands, clearing the tag', () => {
    expect(settledSeen('OLD', 3, null)).toBeNull();
  });

  it('gives null when none is sent and none was held', () => {
    expect(settledSeen(null, 3, undefined)).toBeNull();
  });

  it('gives null when none is sent and the held tag is an empty string', () => {
    expect(settledSeen('', 3, undefined)).toBeNull();
  });

  it('keeps NOT_SEEN beside a null rating', () => {
    expect(settledSeen('NOT_SEEN', null, undefined)).toBe('NOT_SEEN');
  });

  it('drops NOT_SEEN beside a star', () => {
    expect(settledSeen('NOT_SEEN', 4, undefined)).toBeNull();
  });

  it('keeps a sighting beside a star', () => {
    expect(settledSeen('MIST', 4, undefined)).toBe('MIST');
  });

  it('drops a sighting beside a null rating', () => {
    expect(settledSeen('MIST', null, undefined)).toBeNull();
  });
});

describe('entriesFromRows', () => {
  it('shapes each row under its key, in the order the rows came', () => {
    const rows = [
      {
        locationId: 2, eventDate: '2026-06-14', eventType: 'SUNSET', rating: 5, updatedAt: 'u1', seen: 'MIST',
      },
      {
        locationId: 1, eventDate: '2026-06-13', eventType: 'SUNRISE', rating: 2, updatedAt: 'u2',
      },
    ];
    const fresh = entriesFromRows(rows);
    expect([...fresh.keys()]).toStrictEqual(['2|2026-06-14|SUNSET', '1|2026-06-13|SUNRISE']);
    expect(fresh.get('2|2026-06-14|SUNSET')).toStrictEqual({ rating: 5, updatedAt: 'u1', seen: 'MIST' });
    expect(fresh.get('1|2026-06-13|SUNRISE')).toStrictEqual({ rating: 2, updatedAt: 'u2' });
  });

  it('reads a missing rating and updatedAt as null', () => {
    const fresh = entriesFromRows([{ locationId: 1, eventDate: 'd', eventType: 'SUNSET' }]);
    expect(fresh.get('1|d|SUNSET')).toStrictEqual({ rating: null, updatedAt: null });
  });

  it('keeps a rating of zero rather than reading it as null', () => {
    const fresh = entriesFromRows([{
      locationId: 1, eventDate: 'd', eventType: 'SUNSET', rating: 0, updatedAt: 'u',
    }]);
    expect(fresh.get('1|d|SUNSET')).toStrictEqual({ rating: 0, updatedAt: 'u' });
  });

  it('lets a later row for the same key win', () => {
    const fresh = entriesFromRows([
      {
        locationId: 1, eventDate: 'd', eventType: 'SUNSET', rating: 1, updatedAt: 'a',
      },
      {
        locationId: 1, eventDate: 'd', eventType: 'SUNSET', rating: 3, updatedAt: 'b',
      },
    ]);
    expect([...fresh.entries()]).toStrictEqual([['1|d|SUNSET', { rating: 3, updatedAt: 'b' }]]);
  });

  it.each([[null], [undefined], [{}], ['rows'], [7]])('reads %j as no rows', (rows) => {
    expect(entriesFromRows(rows).size).toBe(0);
  });
});

describe('keepLocalWrites', () => {
  it('replaces the read entry with the local one for a key touched after the read began', () => {
    const fresh = new Map([['a', { rating: 1, updatedAt: null }]]);
    const local = new Map([['a', { rating: 5, updatedAt: null }]]);
    const merged = keepLocalWrites(fresh, new Map([['a', 4]]), new Map(), 3, local);
    expect(merged.get('a')).toStrictEqual({ rating: 5, updatedAt: null });
  });

  it('drops the read entry when a key touched after the read began has no local entry', () => {
    const fresh = new Map([['a', { rating: 1, updatedAt: null }]]);
    const merged = keepLocalWrites(fresh, new Map([['a', 4]]), new Map(), 3, new Map());
    expect(merged.has('a')).toBe(false);
  });

  it('leaves a key touched before the read began as the read said', () => {
    const fresh = new Map([['a', { rating: 1, updatedAt: null }]]);
    const local = new Map([['a', { rating: 5, updatedAt: null }]]);
    const merged = keepLocalWrites(fresh, new Map([['a', 3]]), new Map(), 3, local);
    expect(merged.get('a')).toStrictEqual({ rating: 1, updatedAt: null });
  });

  it('keeps the local entry of a key touched before the read began but still being written', () => {
    const fresh = new Map([['a', { rating: 1, updatedAt: null }]]);
    const local = new Map([['a', { rating: 5, updatedAt: null }]]);
    const merged = keepLocalWrites(fresh, new Map([['a', 2]]), new Map([['a', 9]]), 3, local);
    expect(merged.get('a')).toStrictEqual({ rating: 5, updatedAt: null });
  });

  it('adds a locally written key the read did not return', () => {
    const local = new Map([['b', { rating: null, updatedAt: null }]]);
    const merged = keepLocalWrites(new Map(), new Map([['b', 8]]), new Map(), 3, local);
    expect([...merged.entries()]).toStrictEqual([['b', { rating: null, updatedAt: null }]]);
  });

  it('changes the map it is given and returns that same map', () => {
    const fresh = new Map();
    expect(keepLocalWrites(fresh, new Map(), new Map(), 0, new Map())).toBe(fresh);
  });
});

describe('optimisticMine', () => {
  it('writes the new rating with the old updatedAt and the settled tag, leaving the input alone', () => {
    const mine = new Map([['a', { rating: 2, updatedAt: 'u', seen: 'MIST' }]]);
    const next = optimisticMine(mine, 'a', mine.get('a'), 4, undefined);
    expect(next.get('a')).toStrictEqual({ rating: 4, updatedAt: 'u', seen: 'MIST' });
    expect(mine.get('a')).toStrictEqual({ rating: 2, updatedAt: 'u', seen: 'MIST' });
    expect(next).not.toBe(mine);
  });

  it('writes a null updatedAt and no tag for a key with nothing before', () => {
    const next = optimisticMine(new Map(), 'a', undefined, 3, undefined);
    expect(next.get('a')).toStrictEqual({ rating: 3, updatedAt: null });
  });

  it('writes the tag that was sent', () => {
    const next = optimisticMine(new Map(), 'a', undefined, null, 'NOT_SEEN');
    expect(next.get('a')).toStrictEqual({ rating: null, updatedAt: null, seen: 'NOT_SEEN' });
  });

  it('keeps the other keys in their order', () => {
    const mine = new Map([['a', { rating: 1, updatedAt: null }], ['b', { rating: 2, updatedAt: null }]]);
    const next = optimisticMine(mine, 'a', mine.get('a'), 5, null);
    expect([...next.keys()]).toStrictEqual(['a', 'b']);
  });
});

describe('storedMine', () => {
  it('takes rating, updatedAt and tag from a response that carries a rating', () => {
    const dto = { rating: 4, updatedAt: 'srv', seen: 'MIST' };
    const next = storedMine(new Map(), 'a', undefined, { dto, value: 1, seen: 'X' });
    expect(next.get('a')).toStrictEqual({ rating: 4, updatedAt: 'srv', seen: 'MIST' });
  });

  it('reads a null rating in the response as null', () => {
    const dto = { rating: null, updatedAt: 'srv', seen: 'NOT_SEEN' };
    const next = storedMine(new Map(), 'a', undefined, { dto, value: 3, seen: undefined });
    expect(next.get('a')).toStrictEqual({ rating: null, updatedAt: 'srv', seen: 'NOT_SEEN' });
  });

  it('takes the response tag as absent when the response has a rating but no tag', () => {
    const dto = { rating: 4, updatedAt: 'srv' };
    const next = storedMine(new Map(), 'a', { rating: 4, updatedAt: null, seen: 'MIST' }, {
      dto, value: 4, seen: undefined,
    });
    expect(next.get('a')).toStrictEqual({ rating: 4, updatedAt: 'srv' });
  });

  it('falls back to the value written and the settled tag when the response carries no rating', () => {
    const next = storedMine(new Map(), 'a', { rating: 2, updatedAt: 'old', seen: 'MIST' }, {
      dto: { updatedAt: 'srv' }, value: 5, seen: undefined,
    });
    expect(next.get('a')).toStrictEqual({ rating: 5, updatedAt: 'srv', seen: 'MIST' });
  });

  it.each([[undefined], [null]])('falls back to the write with a null updatedAt for a %j response', (dto) => {
    const next = storedMine(new Map(), 'a', undefined, { dto, value: 3, seen: 'MIST' });
    expect(next.get('a')).toStrictEqual({ rating: 3, updatedAt: null, seen: 'MIST' });
  });

  it('leaves the input map alone', () => {
    const mine = new Map([['b', { rating: 1, updatedAt: null }]]);
    const next = storedMine(mine, 'a', undefined, { dto: null, value: 2, seen: null });
    expect([...mine.keys()]).toStrictEqual(['b']);
    expect([...next.keys()]).toStrictEqual(['b', 'a']);
  });
});

describe('rolledBackMine', () => {
  it('puts the previous entry back', () => {
    const mine = new Map([['a', { rating: 5, updatedAt: null }]]);
    const next = rolledBackMine(mine, 'a', { rating: 2, updatedAt: 'u' });
    expect(next.get('a')).toStrictEqual({ rating: 2, updatedAt: 'u' });
    expect(mine.get('a')).toStrictEqual({ rating: 5, updatedAt: null });
  });

  it('deletes the key when there is nothing to restore', () => {
    const mine = new Map([['a', { rating: 5, updatedAt: null }], ['b', { rating: 1, updatedAt: null }]]);
    const next = rolledBackMine(mine, 'a', null);
    expect([...next.keys()]).toStrictEqual(['b']);
    expect(mine.has('a')).toBe(true);
  });
});

describe('toggledSet', () => {
  it('returns the same set when the key is already in', () => {
    const current = new Set(['a']);
    expect(toggledSet(current, 'a', true)).toBe(current);
  });

  it('returns the same set when the key is already out', () => {
    const current = new Set(['a']);
    expect(toggledSet(current, 'b', false)).toBe(current);
  });

  it('adds a key into a copy', () => {
    const current = new Set(['a']);
    const next = toggledSet(current, 'b', true);
    expect([...next]).toStrictEqual(['a', 'b']);
    expect([...current]).toStrictEqual(['a']);
  });

  it('removes a key from a copy', () => {
    const current = new Set(['a', 'b']);
    const next = toggledSet(current, 'a', false);
    expect([...next]).toStrictEqual(['b']);
    expect([...current]).toStrictEqual(['a', 'b']);
  });
});

describe('starSeen', () => {
  it('sends NOT_SEEN for a null rating with no tag given', () => {
    expect(starSeen(null, undefined)).toBe('NOT_SEEN');
  });

  it('sends NOT_SEEN for an undefined rating with no tag given', () => {
    expect(starSeen(undefined, undefined)).toBe('NOT_SEEN');
  });

  it('leaves the tag unsent for a star with no tag given', () => {
    expect(starSeen(4, undefined)).toBeUndefined();
  });

  it('passes a tag given as it stands, for a null rating', () => {
    expect(starSeen(null, 'MIST')).toBe('MIST');
  });

  it('passes an explicit null tag as it stands, for a null rating', () => {
    expect(starSeen(null, null)).toBeNull();
  });

  it('keeps a rating of zero as a star, not as "didn\'t see it"', () => {
    expect(starSeen(0, undefined)).toBeUndefined();
  });
});

describe('coversDate', () => {
  const range = { from: '2026-06-10', to: '2026-06-14' };

  it('covers nothing while rewound', () => {
    expect(coversDate(true, false, range, '2026-06-12')).toBe(false);
  });

  it('covers nothing before the first read has landed', () => {
    expect(coversDate(false, false, null, '2026-06-12')).toBe(false);
  });

  it('covers every date for a LITE reader after the first read', () => {
    expect(coversDate(false, true, range, '2026-01-01')).toBe(true);
  });

  it('covers the first and last dates of the range for anyone else', () => {
    expect(coversDate(false, false, range, '2026-06-10')).toBe(true);
    expect(coversDate(false, false, range, '2026-06-14')).toBe(true);
  });

  it('does not cover a date before the range', () => {
    expect(coversDate(false, false, range, '2026-06-09')).toBe(false);
  });

  it('does not cover a date after the range', () => {
    expect(coversDate(false, false, range, '2026-06-15')).toBe(false);
  });
});

describe('wasReadDate', () => {
  const range = { from: '2026-06-10', to: '2026-06-14' };

  it('is false while rewound', () => {
    expect(wasReadDate(true, range, '2026-06-12')).toBe(false);
  });

  it('is false before the first read has landed', () => {
    expect(wasReadDate(false, null, '2026-06-12')).toBe(false);
  });

  it('is true on the first and last dates of the range', () => {
    expect(wasReadDate(false, range, '2026-06-10')).toBe(true);
    expect(wasReadDate(false, range, '2026-06-14')).toBe(true);
  });

  it('is false just before and just after the range', () => {
    expect(wasReadDate(false, range, '2026-06-09')).toBe(false);
    expect(wasReadDate(false, range, '2026-06-15')).toBe(false);
  });
});
