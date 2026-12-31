import { describe, it, expect } from 'vitest';
import { areaFigure, buildSearchGroups, topWindowFor } from '../utils/planSearch.js';

// Exact-value pins for the named steps buildSearchGroups and topWindowFor are built from: one case per branch.

const win = (over = {}) => ({
  key: 'k1', date: '2026-08-06', targetType: 'SUNRISE', dow: 'Thu', label: 'Thursday Sunrise',
  time: '05:22', verdictLabel: 'Maybe', away: false, ...over,
});
const region = (over = {}) => ({
  id: 1, name: 'Northumberland', baseName: ' Alnwick ', baseLat: 55.4, baseLon: -1.7, enabled: true, ...over,
});
const rowsOf = (groups, id) => groups.find((g) => g.id === id)?.rows ?? [];
const idx = (entries) => ({
  byId: new Map(entries.map((e) => [`${e.id}|${e.date}|${e.type}`, { rating: e.rating }])),
  byName: new Map(),
});

describe('windowFigure', () => {
  const figureOf = (card, reachById) => rowsOf(buildSearchGroups('', { windows: [win(card)], reachById }), 'windows')[0].figure;
  const measured = new Map([[1, { driveMinutes: 30 }]]);

  it('is null when the card has neither a best reach nor a withheld pick', () => {
    expect(figureOf({}, measured)).toBeNull();
  });

  it('is null when bestReachWithheld is truthy but not exactly true', () => {
    expect(figureOf({ bestReachWithheld: 'true' }, measured)).toBeNull();
  });

  it('shows the withheld pick with the reach wording when a drive time exists', () => {
    expect(figureOf({ bestReachWithheld: true, reachLimitMinutes: 45 }, measured)).toStrictEqual({
      value: 'no clear pick',
      caption: 'in reach',
      reason: ': the top rating within reach is well above the places around it',
    });
  });

  it('shows the withheld pick with "here" and no caption when no drive time exists', () => {
    expect(figureOf({ bestReachWithheld: true }, null)).toStrictEqual({
      value: 'no clear pick',
      caption: null,
      reason: ': the top rating here is well above the places around it',
    });
  });

  it('says "best place" with a measured drive but no drive tier (Any)', () => {
    expect(figureOf({ bestReach: { rating: 5 }, reachLimitMinutes: null }, measured))
      .toStrictEqual({ rating: 5, caption: 'best place' });
    expect(figureOf({ bestReachWithheld: true }, measured)).toStrictEqual({
      value: 'no clear pick', caption: null, reason: ': the top rating here is well above the places around it',
    });
  });

  it('prefers the best reach over a withheld flag', () => {
    expect(figureOf({ bestReach: { rating: 5 }, bestReachWithheld: true, reachLimitMinutes: 45 }, measured))
      .toStrictEqual({ rating: 5, caption: 'best in reach' });
  });

  it('treats a reach map whose entries all lack a drive time as unmeasured', () => {
    expect(figureOf({ bestReach: { rating: 2 } }, new Map([[1, { driveMinutes: null }], [2, undefined]])))
      .toStrictEqual({ rating: 2, caption: 'best place' });
  });
});

describe('windowRow sub-line and flags', () => {
  const rowOf = (card, context) => rowsOf(buildSearchGroups('', { windows: [win(card)], context }), 'windows')[0];

  it('joins the time, the verdict and its scope, and offers Open on the screen', () => {
    const row = rowOf({ verdictScope: { tierMinutes: 45 } }, 'screen');
    expect(row.sub).toBe('05:22 · Maybe · within 45m');
    expect(row.subParts).toStrictEqual([
      { text: '05:22', tone: null }, { text: 'Maybe', tone: null }, { text: 'within 45m', tone: null },
    ]);
    expect(row.action).toBe('Open');
    expect(row.disabled).toBe(false);
    expect(row.reason).toBeNull();
  });

  it('offers Show on the map', () => {
    expect(rowOf({}, 'map').action).toBe('Show');
  });

  it('says Not forecast, drops the scope, and is disabled for an away day', () => {
    const row = rowOf({ away: true, verdictLabel: 'Good', verdictScope: { tierMinutes: 45 } }, 'screen');
    expect(row.sub).toBe('05:22 · Not forecast');
    expect(row.action).toBeNull();
    expect(row.disabled).toBe(true);
    expect(row.reason).toBe('Not forecast — away this day');
  });

  it('marks the typed word in the label, and leaves a fuzzy match unmarked', () => {
    const exact = rowsOf(buildSearchGroups('sunrise', { windows: [win()] }), 'windows')[0];
    expect(exact.marks).toStrictEqual([9, 16]);
    const fuzzy = rowsOf(buildSearchGroups('thursdy', { windows: [win()] }), 'windows')[0];
    expect(fuzzy.marks).toBeNull();
  });
});

describe('region rows on the screen', () => {
  const rowOf = (r, originId = null) => rowsOf(buildSearchGroups('northumberland', { regions: [r], originId }), 'regions')[0];

  it('offers Plan from here for a based, enabled region that is not the origin', () => {
    const row = rowOf(region());
    expect(row.action).toBe('Plan from here');
    expect(row.sub).toBe('Plan from Alnwick');
    expect(row.subParts).toStrictEqual([{ text: 'Plan from Alnwick', tone: null }]);
    expect(row.disabled).toBe(false);
    expect(row.reason).toBeNull();
    expect(row.marks).toStrictEqual([0, 14]);
    expect(row.figure).toBeNull();
  });

  it('reads Planning now and refuses the region that is already the origin', () => {
    const row = rowOf(region(), 1);
    expect(row.action).toBe('Planning now');
    expect(row.sub).toBe('Planning from here');
    expect(row.disabled).toBe(true);
    expect(row.reason).toBe("You're already planning from here");
  });

  it('refuses a switched-off region first, even when it is also baseless', () => {
    const row = rowOf(region({ enabled: false, baseName: '' }));
    expect(row.action).toBeNull();
    expect(row.sub).toBe('Switched off');
    expect(row.disabled).toBe(true);
    expect(row.reason).toBe('This region is switched off');
  });

  it('refuses a baseless region with its own wording', () => {
    const row = rowOf(region({ baseName: null }));
    expect(row.action).toBeNull();
    expect(row.sub).toBe('No base town set');
    expect(row.reason).toBe('This region has no base town to plan from');
  });

  it('words the group "Plan from here"', () => {
    expect(buildSearchGroups('northumberland', { regions: [region()] }).map((g) => g.title)).toStrictEqual(['Plan from here']);
  });
});

describe('region rows on the map', () => {
  const rowOf = (r) => rowsOf(buildSearchGroups('northumberland', { regions: [r], context: 'map', originId: 1 }), 'regions')[0];

  it('frames a region that is the origin and baseless, never refusing it', () => {
    const row = rowOf(region({ baseName: '' }));
    expect(row.action).toBe('Show');
    expect(row.sub).toBe('Frame on the map');
    expect(row.subParts).toStrictEqual([{ text: 'Frame on the map', tone: null }]);
    expect(row.disabled).toBe(false);
    expect(row.reason).toBeNull();
  });

  it('refuses only a switched-off region', () => {
    const row = rowOf(region({ enabled: false }));
    expect(row.action).toBeNull();
    expect(row.sub).toBe('Switched off');
    expect(row.disabled).toBe(true);
    expect(row.reason).toBe('This region is switched off');
  });

  it('words the group "Regions"', () => {
    expect(buildSearchGroups('northumberland', { regions: [region()], context: 'map' }).map((g) => g.title))
      .toStrictEqual(['Regions']);
  });
});

describe('area rows', () => {
  const area = (over = {}) => ({
    id: 7, name: 'Hadrian\'s Wall', aliases: ['roman wall'], locationIds: [1, 2], kind: 'SUB_REGION', ...over,
  });
  const outlook = (windows) => new Map([[7, windows]]);
  const rowOf = (query, a, extra = {}) => rowsOf(buildSearchGroups(query, { areas: [a], ...extra }), 'areas')[0];

  it('names the kind and the spot count, and no alias when the name is what matched', () => {
    const row = rowOf('hadrian', area());
    expect(row.sub).toBe('Sub-region · 2 spots');
    expect(row.figure).toBeNull();
    expect(row.action).toBe('Its spots');
    expect(row.bookmarked).toBe(false);
  });

  it('names the alias when only the alias matched', () => {
    expect(rowOf('roman', area()).sub).toBe('Sub-region · 2 spots · also roman wall');
  });

  it('names the alias on a fuzzy match through the alias', () => {
    const row = rowOf('romen wall', area());
    expect(row.sub).toBe('Sub-region · 2 spots · also roman wall');
    expect(row.marks).toBeNull();
  });

  it('falls back to the Named area label, one spot, and no spots at all', () => {
    expect(rowOf('hadrian', area({ kind: 'OTHER', locationIds: [1] })).sub).toBe('Named area · 1 spot');
    expect(rowOf('hadrian', area({ kind: undefined, locationIds: undefined, aliases: undefined })).sub)
      .toBe('Named area · 0 spots');
  });

  it('adds the rated count, the outside-your-picks tone, the figure and Show on the map', () => {
    const windows = [win({ key: '2026-08-06:SUNRISE', label: 'Thursday Sunrise' })];
    const areaOutlook = outlook([{
      date: '2026-08-06', targetType: 'SUNRISE', topRating: 4, ratedMembers: 3, gatedMembers: 2, totalMembers: 5,
    }]);
    const row = rowOf('hadrian', area(), { windows, areaOutlook, context: 'map' });
    expect(row.sub).toBe('Sub-region · 2 spots · 3 rated · 2 outside your picks');
    expect(row.subParts[3]).toStrictEqual({ text: '2 outside your picks', tone: 'outside' });
    expect(row.figure).toStrictEqual({
      rating: 4,
      caption: 'Thursday Sunrise',
      reason: ': the top of 3 rated spots, not a verdict on the area',
    });
    expect(row.action).toBe('Show');
  });

  it('omits the outside note when none are gated and the figure when nothing is rated', () => {
    const windows = [win({ key: '2026-08-06:SUNRISE' })];
    const areaOutlook = outlook([{
      date: '2026-08-06', targetType: 'SUNRISE', topRating: null, ratedMembers: 0, gatedMembers: 0, totalMembers: 5,
    }]);
    const row = rowOf('hadrian', area(), { windows, areaOutlook });
    expect(row.sub).toBe('Sub-region · 2 spots · 0 rated');
    expect(row.figure).toBeNull();
  });

  it('marks a bookmarked area', () => {
    const favourites = { areaIds: new Set([7]), placeIds: new Set() };
    expect(rowOf('hadrian', area(), { favourites }).bookmarked).toBe(true);
    expect(rowOf('hadrian', area({ id: 8 }), { favourites }).bookmarked).toBe(false);
  });
});

describe('location rows', () => {
  const spot = (over = {}) => ({ id: 5, name: 'Bamburgh Castle', regionName: 'Northumberland', ...over });
  const rowOf = (s, extra = {}) => rowsOf(buildSearchGroups('bamburgh', { locations: [s], ...extra }), 'locations')[0];

  it('prints the region alone when nothing else is known', () => {
    const row = rowOf(spot());
    expect(row.sub).toBe('Northumberland');
    expect(row.subParts).toStrictEqual([{ text: 'Northumberland', tone: null }]);
    expect(row.figure).toBeNull();
    expect(row.action).toBe('Next few days');
    expect(row.bookmarked).toBe(false);
  });

  it('adds the drive time, formatted, and Show on map', () => {
    const row = rowOf(spot(), { reachById: new Map([[5, { driveMinutes: 95 }]]), context: 'map' });
    expect(row.sub).toBe('Northumberland · 1h 35min');
    expect(row.action).toBe('Show on map');
  });

  it('drops the drive clause for an unknown or missing drive and for a spot with no id', () => {
    expect(rowOf(spot(), { reachById: new Map([[5, { driveMinutes: null }]]) }).sub).toBe('Northumberland');
    expect(rowOf(spot({ id: undefined }), { reachById: new Map([[undefined, { driveMinutes: 20 }]]) }).sub)
      .toBe('Northumberland');
  });

  it('adds the outside note with a tone when the scope is known and excludes the region', () => {
    const row = rowOf(spot(), { scopeRegionNames: ['Tyne and Wear'], origin: { name: 'Newcastle' } });
    expect(row.sub).toBe('Northumberland · outside Newcastle');
    expect(row.subParts).toStrictEqual([
      { text: 'Northumberland', tone: null }, { text: 'outside Newcastle', tone: 'outside' },
    ]);
  });

  it('words the outside note by the drive area when there is no origin', () => {
    expect(rowOf(spot(), { scopeRegionNames: ['Tyne and Wear'] }).sub)
      .toBe('Northumberland · outside your 3h area');
  });

  it('says nothing outside when the scope is empty, absent, includes the region, or the spot has no region', () => {
    expect(rowOf(spot(), { scopeRegionNames: [] }).sub).toBe('Northumberland');
    expect(rowOf(spot(), { scopeRegionNames: null }).sub).toBe('Northumberland');
    expect(rowOf(spot(), { scopeRegionNames: ['Northumberland'] }).sub).toBe('Northumberland');
    expect(rowOf(spot({ regionName: '' }), { scopeRegionNames: ['Tyne and Wear'] }).sub).toBe('');
  });

  it('carries the top window as the figure', () => {
    const windows = [win({ date: '2026-08-06', targetType: 'SUNRISE' })];
    const scoreIndex = idx([{ id: 5, date: '2026-08-06', type: 'SUNRISE', rating: 4 }]);
    expect(rowOf(spot(), { windows, scoreIndex }).figure).toStrictEqual({ rating: 4, caption: 'Thursday Sunrise' });
  });

  it('marks a bookmarked place, and never one with no id', () => {
    const favourites = { areaIds: new Set(), placeIds: new Set([5]) };
    expect(rowOf(spot(), { favourites }).bookmarked).toBe(true);
    expect(rowOf(spot({ id: 6 }), { favourites }).bookmarked).toBe(false);
    // A set that (wrongly) holds undefined must still not bookmark a place with no id.
    expect(rowOf(spot({ id: undefined }), { favourites: { areaIds: new Set(), placeIds: new Set([undefined]) } }).bookmarked)
      .toBe(false);
  });
});

describe('the Your places group at rest', () => {
  const favourites = { areaIds: new Set([7, 8]), placeIds: new Set([5, 6]) };
  const areas = [
    { id: 7, name: 'Hadrian\'s Wall', locationIds: [] }, { id: 9, name: 'Cheviots' }, { id: 8, name: 'Lakes' },
  ];
  const locations = [{ id: 5, name: 'Bamburgh' }, { id: 4, name: 'Craster' }, { id: 6, name: 'Seahouses' }];

  it('lists the bookmarked areas then places, prefixed and unmarked, above the windows', () => {
    const groups = buildSearchGroups('', { windows: [win()], areas, locations, favourites });
    expect(groups.map((g) => g.id)).toStrictEqual(['favourites', 'windows']);
    expect(groups[0].mark).toBe(true);
    expect(groups[0].rows.map((r) => [r.key, r.marks, r.bookmarked])).toStrictEqual([
      ['fav:area:7', null, true], ['fav:area:8', null, true], ['fav:location:5', null, true], ['fav:location:6', null, true],
    ]);
  });

  it('caps the group at eight rows, areas first', () => {
    const manyAreas = Array.from({ length: 6 }, (_, i) => ({ id: i, name: `Area ${i}` }));
    const manyPlaces = Array.from({ length: 6 }, (_, i) => ({ id: 100 + i, name: `Place ${i}` }));
    const fav = { areaIds: new Set(manyAreas.map((a) => a.id)), placeIds: new Set(manyPlaces.map((p) => p.id)) };
    const rows = buildSearchGroups('', { areas: manyAreas, locations: manyPlaces, favourites: fav })[0].rows;
    expect(rows.map((r) => r.key)).toStrictEqual([
      'fav:area:0', 'fav:area:1', 'fav:area:2', 'fav:area:3', 'fav:area:4', 'fav:area:5',
      'fav:location:100', 'fav:location:101',
    ]);
  });

  it('is absent while typing, with no favourites provider, and when nothing is bookmarked', () => {
    expect(buildSearchGroups('wall', { areas, locations, favourites }).map((g) => g.id)).toStrictEqual(['areas']);
    expect(buildSearchGroups('', { areas, locations })).toStrictEqual([]);
    expect(buildSearchGroups('', { areas, locations, favourites: { areaIds: new Set(), placeIds: new Set() } })).toStrictEqual([]);
  });

  it('skips null entries and places without an id', () => {
    const rows = buildSearchGroups('', {
      areas: [null, areas[0]], locations: [null, { name: 'No id' }, locations[0]], favourites,
    })[0].rows;
    expect(rows.map((r) => r.key)).toStrictEqual(['fav:area:7', 'fav:location:5']);
  });
});

describe('group order and bookmarks inside a tier', () => {
  it('orders windows, regions, areas, locations and puts a bookmarked match first in its own tier', () => {
    const favourites = { areaIds: new Set(), placeIds: new Set([2]) };
    const groups = buildSearchGroups('north', {
      windows: [win({ label: 'North Sunrise' })],
      regions: [region()],
      areas: [{ id: 1, name: 'North Pennines' }],
      locations: [{ id: 1, name: 'North Beach' }, { id: 2, name: 'Northern Gap' }],
      favourites,
    });
    expect(groups.map((g) => g.id)).toStrictEqual(['windows', 'regions', 'areas', 'locations']);
    expect(rowsOf(groups, 'locations').map((r) => r.label)).toStrictEqual(['Northern Gap', 'North Beach']);
  });

  it('accepts no second argument at all', () => {
    expect(buildSearchGroups('anything')).toStrictEqual([]);
  });
});

describe('topWindowFor', () => {
  const card = (over = {}) => win({ date: '2026-08-06', targetType: 'SUNRISE', ...over });
  const scores = idx([
    { id: 5, date: '2026-08-06', type: 'SUNRISE', rating: 3 },
    { id: 5, date: '2026-08-07', type: 'SUNSET', rating: 5 },
    { id: 5, date: '2026-08-08', type: 'SUNSET', rating: 5 },
  ]);
  const spot = { id: 5, name: 'Bamburgh' };

  it('returns null without a score index, and for a spot that is not a sky subject', () => {
    expect(topWindowFor(spot, [card()], null)).toBeNull();
    expect(topWindowFor({ ...spot, skySubject: false }, [card()], scores)).toBeNull();
  });

  it('treats an undefined skySubject as a sky subject', () => {
    expect(topWindowFor({ ...spot, skySubject: undefined }, [card()], scores))
      .toStrictEqual({ rating: 3, label: 'Thursday Sunrise', date: '2026-08-06', targetType: 'SUNRISE' });
  });

  it('is null for no windows, for null and away cards, and for unrated windows', () => {
    expect(topWindowFor(spot, null, scores)).toBeNull();
    expect(topWindowFor(spot, [null, card({ away: true })], scores)).toBeNull();
    expect(topWindowFor(spot, [card({ date: '2026-09-01' })], scores)).toBeNull();
  });

  it('picks the highest rating, and the earliest of equal ratings', () => {
    const windows = [
      card(),
      card({ date: '2026-08-07', targetType: 'SUNSET', label: 'Friday Sunset' }),
      card({ date: '2026-08-08', targetType: 'SUNSET', label: 'Saturday Sunset' }),
    ];
    expect(topWindowFor(spot, windows, scores))
      .toStrictEqual({ rating: 5, label: 'Friday Sunset', date: '2026-08-07', targetType: 'SUNSET' });
  });

  it('builds a caption from the weekday and event when the card has no label', () => {
    expect(topWindowFor(spot, [card({ label: '', dow: 'Thu', sunrise: true })], scores).label).toBe('Thu sunrise');
    expect(topWindowFor(spot, [card({ label: undefined, dow: 'Thu', sunrise: false })], scores).label).toBe('Thu sunset');
  });

  it('finds a spot with no id by name, and tolerates a missing spot', () => {
    const byName = { byId: new Map(), byName: new Map([['Bamburgh|2026-08-06|SUNRISE', { rating: 2 }]]) };
    expect(topWindowFor({ name: 'Bamburgh' }, [card()], byName)).toStrictEqual({
      rating: 2, label: 'Thursday Sunrise', date: '2026-08-06', targetType: 'SUNRISE',
    });
    expect(topWindowFor(undefined, [card()], byName)).toBeNull();
  });
});

describe('full row shapes', () => {
  const ROW_KEYS = {
    window: ['kind', 'key', 'windowKey', 'label', 'glyph', 'marks', 'figure', 'action', 'subParts', 'sub', 'disabled', 'reason'],
    region: ['kind', 'key', 'region', 'label', 'glyph', 'marks', 'figure', 'action', 'subParts', 'sub', 'disabled', 'reason'],
    area: ['kind', 'key', 'area', 'label', 'glyph', 'marks', 'figure', 'action', 'subParts', 'sub', 'bookmarked'],
    location: ['kind', 'key', 'spot', 'label', 'glyph', 'marks', 'figure', 'action', 'subParts', 'sub', 'bookmarked'],
  };

  it('window row has exactly these keys and values', () => {
    const card = win({ bestReach: { rating: 4 }, reachLimitMinutes: 45, verdictScope: { tierMinutes: 45 } });
    const reachById = new Map([[1, { driveMinutes: 30 }]]);
    const row = rowsOf(buildSearchGroups('thursday', { windows: [card], reachById }), 'windows')[0];
    expect(Object.keys(row)).toStrictEqual(ROW_KEYS.window);
    expect(row).toStrictEqual({
      kind: 'window',
      key: 'window:k1',
      windowKey: 'k1',
      label: 'Thursday Sunrise',
      glyph: '◷',
      marks: [0, 8],
      figure: { rating: 4, caption: 'best in reach' },
      action: 'Open',
      subParts: [{ text: '05:22', tone: null }, { text: 'Maybe', tone: null }, { text: 'within 45m', tone: null }],
      sub: '05:22 · Maybe · within 45m',
      disabled: false,
      reason: null,
    });
  });

  it.each([
    ['map', { context: 'map' }, 'Show', 'Frame on the map'],
    ['screen', {}, 'Plan from here', 'Plan from Alnwick'],
  ])('%s region row has exactly these keys and values', (_surface, options, action, sub) => {
    const r = region();
    const row = rowsOf(buildSearchGroups('north', { regions: [r], ...options }), 'regions')[0];
    expect(Object.keys(row)).toStrictEqual(ROW_KEYS.region);
    expect(row).toStrictEqual({
      kind: 'region',
      key: 'region:1',
      region: r,
      label: 'Northumberland',
      glyph: '◎',
      marks: [0, 5],
      figure: null,
      action,
      subParts: [{ text: sub, tone: null }],
      sub,
      disabled: false,
      reason: null,
    });
  });

  it('area row has exactly these keys and values', () => {
    const a = { id: 7, name: 'Hadrian\'s Wall', aliases: [], locationIds: [1, 2], kind: 'SUB_REGION' };
    const row = rowsOf(buildSearchGroups('hadrian', { areas: [a] }), 'areas')[0];
    expect(Object.keys(row)).toStrictEqual(ROW_KEYS.area);
    expect(row).toStrictEqual({
      kind: 'area',
      key: 'area:7',
      area: a,
      label: 'Hadrian\'s Wall',
      glyph: '▦',
      marks: [0, 7],
      figure: null,
      action: 'Its spots',
      subParts: [{ text: 'Sub-region', tone: null }, { text: '2 spots', tone: null }],
      sub: 'Sub-region · 2 spots',
      bookmarked: false,
    });
  });

  it('location row has exactly these keys and values', () => {
    const s = { id: 5, name: 'Bamburgh Castle', regionName: 'Northumberland' };
    const row = rowsOf(buildSearchGroups('bamburgh', { locations: [s] }), 'locations')[0];
    expect(Object.keys(row)).toStrictEqual(ROW_KEYS.location);
    expect(row).toStrictEqual({
      kind: 'location',
      key: 'location:5',
      spot: s,
      label: 'Bamburgh Castle',
      glyph: '◇',
      marks: [0, 8],
      figure: null,
      action: 'Next few days',
      subParts: [{ text: 'Northumberland', tone: null }],
      sub: 'Northumberland',
      bookmarked: false,
    });
  });

  it('Your places (favourite) row has exactly these keys and values', () => {
    const s = { id: 5, name: 'Bamburgh Castle', regionName: 'Northumberland' };
    const favourites = { areaIds: new Set(), placeIds: new Set([5]) };
    const row = buildSearchGroups('', { locations: [s], favourites })[0].rows[0];
    expect(Object.keys(row)).toStrictEqual(ROW_KEYS.location);
    expect(row).toStrictEqual({
      kind: 'location',
      key: 'fav:location:5',
      spot: s,
      label: 'Bamburgh Castle',
      glyph: '◇',
      marks: null,
      figure: null,
      action: 'Next few days',
      subParts: [{ text: 'Northumberland', tone: null }],
      sub: 'Northumberland',
      bookmarked: true,
    });
  });
});

describe('areaFigure with no cards', () => {
  it('is null for a null card list even when the outlook has windows', () => {
    expect(areaFigure([{ date: '2026-08-06', targetType: 'SUNRISE', topRating: 4 }], null)).toBeNull();
  });
});
