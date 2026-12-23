import { describe, it, expect } from 'vitest';
import {
  NO_HIGHLIGHT, askHighlightOf, comingUpEntryIdsOf, mapFindWindowsOf, picksFactsOf, planSafetyOf,
  mappablePlaceOf,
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

describe('mappablePlaceOf', () => {
  const at = { lat: 55, lon: -1 };
  const roster = [
    { id: 1, name: 'Bamburgh', ...at },
    { id: 2, name: 'Craster', ...at },
    { id: 3, name: 'Craster', ...at },
    { name: 'No id', ...at },
    { id: 4, name: 'Switched off', enabled: false, ...at },
    { id: 5, name: 'No coordinates' },
  ];

  it('finds the location by id first', () => {
    expect(mappablePlaceOf({ id: 3, name: 'Bamburgh' }, roster)).toBe(roster[2]);
  });

  it('falls back to the first location with the name when the id matches nothing, or there is none', () => {
    expect(mappablePlaceOf({ id: 99, name: 'Craster' }, roster)).toBe(roster[1]);
    expect(mappablePlaceOf({ name: 'Craster' }, roster)).toBe(roster[1]);
  });

  it('⚠️ is null for a place the map cannot show: switched off, or with no coordinates', () => {
    expect(mappablePlaceOf({ id: 4, name: 'Switched off' }, roster)).toBeNull();
    expect(mappablePlaceOf({ id: 5, name: 'No coordinates' }, roster)).toBeNull();
  });

  it('is null when nothing matches, with no place, or with no roster', () => {
    expect(mappablePlaceOf({ id: 99, name: 'Alnmouth' }, roster)).toBeNull();
    expect(mappablePlaceOf(null, roster)).toBeNull();
    expect(mappablePlaceOf({ id: 1, name: 'Bamburgh' }, null)).toBeNull();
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
