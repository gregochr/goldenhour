import { describe, it, expect } from 'vitest';
import {
  NO_HIGHLIGHT, askHighlightOf, comingUpEntryIdsOf, mapFindWindowsOf, picksFactsOf, planSafetyOf,
  sheetLocationOf, sheetPlanFromOf,
} from '../utils/shellDerivations.js';

describe('picksFactsOf', () => {
  it('counts the allowed ids against the roster for a picks-shaped body', () => {
    expect(picksFactsOf([4, 5, 6], 40)).toEqual({ allowed: 3, total: 40 });
  });

  it('counts zero allowed ids as a picks-shaped body, not as null', () => {
    expect(picksFactsOf([], 12)).toEqual({ allowed: 0, total: 12 });
  });

  it('is null for a body with no allowed-ids list', () => {
    expect(picksFactsOf(null, 12)).toBeNull();
    expect(picksFactsOf(undefined, 12)).toBeNull();
  });

  it('is null when the allowed ids are not an array', () => {
    expect(picksFactsOf('4,5', 12)).toBeNull();
  });
});

describe('comingUpEntryIdsOf', () => {
  it('lists every served entry id once the feed is ready', () => {
    const ids = comingUpEntryIdsOf('ready', { entries: [{ id: 'a' }, { id: 'b' }, { id: 'a' }] });
    expect([...ids]).toEqual(['a', 'b']);
  });

  it('is empty for a ready feed with no entries list', () => {
    expect([...comingUpEntryIdsOf('ready', {})]).toEqual([]);
    expect([...comingUpEntryIdsOf('ready', null)]).toEqual([]);
  });

  it('is empty while a retry loads even though a stale feed is held', () => {
    expect([...comingUpEntryIdsOf('loading', { entries: [{ id: 'a' }] })]).toEqual([]);
  });

  it('is empty after a failure', () => {
    expect([...comingUpEntryIdsOf('error', { entries: [{ id: 'a' }] })]).toEqual([]);
  });

  it('returns a new set on each call', () => {
    expect(comingUpEntryIdsOf('loading', null)).not.toBe(comingUpEntryIdsOf('loading', null));
  });
});

describe('sheetLocationOf', () => {
  const roster = [
    { id: 1, name: 'Bamburgh' },
    { id: 2, name: 'Seahouses' },
    null,
    { id: 3, name: 'Seahouses' },
  ];

  it('finds the location by id first', () => {
    expect(sheetLocationOf({ id: 3, name: 'Seahouses' }, roster)).toBe(roster[3]);
  });

  it('falls back to the first location with the name when the id matches nothing', () => {
    expect(sheetLocationOf({ id: 99, name: 'Seahouses' }, roster)).toBe(roster[1]);
  });

  it('matches by name alone when the spot has no id', () => {
    expect(sheetLocationOf({ id: null, name: 'Bamburgh' }, roster)).toBe(roster[0]);
    expect(sheetLocationOf({ name: 'Bamburgh' }, roster)).toBe(roster[0]);
  });

  it('does not let a spot with no id match a roster entry that has no id', () => {
    const noId = [{ id: null, name: 'Other' }, { id: 1, name: 'Bamburgh' }];
    expect(sheetLocationOf({ id: null, name: 'Nowhere' }, noId)).toBeNull();
  });

  it('is null when neither id nor name matches', () => {
    expect(sheetLocationOf({ id: 99, name: 'Nowhere' }, roster)).toBeNull();
  });

  it('is null with no spot', () => {
    expect(sheetLocationOf(null, roster)).toBeNull();
  });

  it('is null when the roster is not an array', () => {
    expect(sheetLocationOf({ id: 1, name: 'Bamburgh' }, null)).toBeNull();
    expect(sheetLocationOf({ id: 1, name: 'Bamburgh' }, undefined)).toBeNull();
  });
});

describe('askHighlightOf', () => {
  const on = {
    askAvailable: true,
    operationsShown: false,
    mapOpen: false,
    askSheetShown: false,
    askActiveRank: 2,
    pickCards: [
      { rank: 1, windowKey: '2026-01-01|SUNRISE' },
      { rank: 2, windowKey: '2026-01-01|SUNSET' },
      { rank: 3, windowKey: '2026-01-02|ASTRO', night: true },
    ],
  };

  it('rings the card the selected pick joins to, keyed by window and valued by rank', () => {
    expect([...askHighlightOf(on).entries()]).toEqual([['2026-01-01|SUNSET', 2]]);
  });

  it('highlights nothing for a night pick', () => {
    expect(askHighlightOf({ ...on, askActiveRank: 3 })).toBe(NO_HIGHLIGHT);
  });

  it('joins the selected rank to the card that carries it, skipping a card with no rank', () => {
    const mixed = {
      ...on,
      askActiveRank: 2,
      pickCards: [{ windowKey: '2026-01-01|SUNRISE' }, { rank: 2, windowKey: '2026-01-01|SUNSET' }],
    };
    expect([...askHighlightOf(mixed).entries()]).toEqual([['2026-01-01|SUNSET', 2]]);
  });

  it('highlights nothing when no pick is selected, even beside a card with no rank', () => {
    const unranked = { ...on, askActiveRank: undefined, pickCards: [{ windowKey: '2026-01-01|SUNSET' }] };
    expect(askHighlightOf(unranked)).toBe(NO_HIGHLIGHT);
  });

  it('highlights nothing when the selected rank joins to no card', () => {
    expect(askHighlightOf({ ...on, askActiveRank: 9 })).toBe(NO_HIGHLIGHT);
  });

  it('highlights nothing with no selected pick', () => {
    expect(askHighlightOf({ ...on, askActiveRank: null })).toBe(NO_HIGHLIGHT);
    expect(askHighlightOf({ ...on, askActiveRank: undefined })).toBe(NO_HIGHLIGHT);
  });

  it('highlights nothing once Ask is unavailable', () => {
    expect(askHighlightOf({ ...on, askAvailable: false })).toBe(NO_HIGHLIGHT);
  });

  it('highlights nothing while Operations is shown', () => {
    expect(askHighlightOf({ ...on, operationsShown: true })).toBe(NO_HIGHLIGHT);
  });

  it('highlights nothing while the map view is open', () => {
    expect(askHighlightOf({ ...on, mapOpen: true })).toBe(NO_HIGHLIGHT);
  });

  it('highlights nothing while the Ask sheet is shown', () => {
    expect(askHighlightOf({ ...on, askSheetShown: true })).toBe(NO_HIGHLIGHT);
  });

  it('shares one empty map for every no-highlight answer', () => {
    expect(NO_HIGHLIGHT.size).toBe(0);
    expect(askHighlightOf({ ...on, askActiveRank: null })).toBe(askHighlightOf({ ...on, mapOpen: true }));
  });
});

describe('sheetPlanFromOf', () => {
  const north = { id: 1, name: 'North', enabled: true, baseName: 'Alnwick', baseLat: 55.4, baseLon: -1.7 };

  it('offers the region as the origin when nothing rules it out', () => {
    expect(sheetPlanFromOf({ regionName: 'North' }, [north], { id: 2 })).toEqual({
      name: 'North', reason: null, region: north,
    });
  });

  it('is null for a spot with no region name', () => {
    expect(sheetPlanFromOf({ regionName: '' }, [north], null)).toBeNull();
    expect(sheetPlanFromOf({}, [north], null)).toBeNull();
    expect(sheetPlanFromOf(null, [north], null)).toBeNull();
  });

  it('is null for a spot with no region name even when a roster record has a null name', () => {
    expect(sheetPlanFromOf({}, [{ id: 1, name: null, enabled: true }], null)).toBeNull();
  });

  it('skips empty roster entries when looking for the region record', () => {
    expect(sheetPlanFromOf({ regionName: 'North' }, [null, north], { id: 2 })).toEqual({
      name: 'North', reason: null, region: north,
    });
  });

  it('is null when the region record is not in the roster', () => {
    expect(sheetPlanFromOf({ regionName: 'Gone' }, [north], null)).toBeNull();
    expect(sheetPlanFromOf({ regionName: 'North' }, null, null)).toBeNull();
  });

  it('says a switched-off region is switched off, and offers no region', () => {
    const off = { ...north, enabled: false };
    expect(sheetPlanFromOf({ regionName: 'North' }, [off], null)).toEqual({
      name: 'North', reason: 'North is switched off', region: null,
    });
  });

  it('says a region with no base town has no base town to plan from', () => {
    const baseless = { id: 1, name: 'North', enabled: true, baseName: '', baseLat: null, baseLon: null };
    expect(sheetPlanFromOf({ regionName: 'North' }, [baseless], null)).toEqual({
      name: 'North', reason: 'North has no base town to plan from', region: null,
    });
  });

  it('says the current origin is already the one planned from', () => {
    expect(sheetPlanFromOf({ regionName: 'North' }, [north], { id: 1 })).toEqual({
      name: 'North', reason: 'Already planning from North', region: null,
    });
  });

  it('puts switched off ahead of no base and already planning when all three hold', () => {
    const all = { id: 1, name: 'North', enabled: false, baseName: '' };
    expect(sheetPlanFromOf({ regionName: 'North' }, [all], { id: 1 }).reason).toBe('North is switched off');
  });

  it('puts no base ahead of already planning when both hold', () => {
    const both = { id: 1, name: 'North', enabled: true, baseName: '' };
    expect(sheetPlanFromOf({ regionName: 'North' }, [both], { id: 1 }).reason).toBe(
      'North has no base town to plan from',
    );
  });
});

describe('mapFindWindowsOf', () => {
  const cards = [{ date: '2026-01-01' }, { date: '2026-01-02' }, { date: '2026-01-03' }];

  it('keeps only the windows whose date the map can reach', () => {
    expect(mapFindWindowsOf(cards, ['2026-01-02', '2026-01-03'])).toEqual([cards[1], cards[2]]);
  });

  it('keeps nothing for an empty, known forecast', () => {
    expect(mapFindWindowsOf(cards, [])).toEqual([]);
  });

  it('keeps every card, as the same array, while the forecast dates are not known', () => {
    expect(mapFindWindowsOf(cards, null)).toBe(cards);
    expect(mapFindWindowsOf(cards, undefined)).toBe(cards);
  });
});

describe('planSafetyOf', () => {
  const noIndex = new Map();

  it('names the first window carrying a safety note, with its kicker and time', () => {
    const cards = [
      { key: 'a', allBadges: [{ type: 'X', label: 'L' }], kicker: 'Mon', when: 'sunrise' },
      { key: 'b', allBadges: [{ type: 'X', label: 'L', safetyNote: 'Use a solar filter' }], kicker: 'Tue', when: 'sunset' },
      { key: 'c', allBadges: [{ type: 'X', label: 'L', safetyNote: 'Later note' }], kicker: 'Wed', when: 'sunrise' },
    ];
    expect(planSafetyOf(cards, noIndex, null)).toEqual({ note: 'Use a solar filter', window: 'Tue sunset' });
  });

  it('leaves out a missing kicker or time from the window name', () => {
    const cards = [{ key: 'a', allBadges: [{ type: 'X', safetyNote: 'N' }], kicker: null, when: 'sunrise' }];
    expect(planSafetyOf(cards, noIndex, null)).toEqual({ note: 'N', window: 'sunrise' });
    const bare = [{ key: 'a', allBadges: [{ type: 'X', safetyNote: 'N' }], kicker: 'Mon', when: undefined }];
    expect(planSafetyOf(bare, noIndex, null)).toEqual({ note: 'N', window: 'Mon' });
  });

  it('is null when no badge carries a safety note', () => {
    const cards = [{ key: 'a', allBadges: [{ type: 'X', label: 'L' }], kicker: 'Mon', when: 'sunrise' }];
    expect(planSafetyOf(cards, noIndex, null)).toBeNull();
  });

  it('is null with no cards', () => {
    expect(planSafetyOf([], noIndex, null)).toBeNull();
  });

  it('is null when the scope filter drops the only hazard badge', () => {
    const cards = [{ key: 'a', allBadges: [{ type: 'INVERSION', label: 'L', safetyNote: 'N' }], kicker: 'Mon', when: 'sunrise' }];
    const index = new Map([['a', [{ type: 'INVERSION', label: 'L', regions: ['South'] }]]]);
    expect(planSafetyOf(cards, index, ['North'])).toBeNull();
  });

  it('keeps the hazard badge when its region is in scope', () => {
    const cards = [{ key: 'a', allBadges: [{ type: 'INVERSION', label: 'L', safetyNote: 'N' }], kicker: 'Mon', when: 'sunrise' }];
    const index = new Map([['a', [{ type: 'INVERSION', label: 'L', regions: ['North'] }]]]);
    expect(planSafetyOf(cards, index, ['North'])).toEqual({ note: 'N', window: 'Mon sunrise' });
  });
});
