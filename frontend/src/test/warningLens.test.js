import { describe, it, expect } from 'vitest';
import {
  MAP_HORIZON_DAYS,
  NOT_IN_FORCE_LINE,
  entryWindow,
  hiddenByFilters,
  lensCoverage,
  lensRegion,
  lensStripModel,
  regionCountText,
  regionHasSevereWarning,
  regionWarningLines,
  regionWarningSentence,
  whereSpoken,
  warningAppliesTo,
  warningDoorWindow,
  warningOverlapsHorizon,
} from '../utils/warningLens.js';
import { response, warning } from './warningsFixture.js';

const DATE = '2026-10-22';
const NEXT = '2026-10-23';
const REGIONS = [
  { id: 10, name: 'North East', placeCount: 2 },
  { id: 11, name: 'Lake District', placeCount: 1 },
];
const W = (overrides = {}) => warning({
  warningId: 'w',
  locationIds: [1, 2, 3],
  regions: REGIONS,
  validFrom: `${DATE}T00:00:00Z`,
  validTo: `${NEXT}T23:00:00Z`,
  ...overrides,
});
const roster = [
  { id: 1, name: 'A', regionName: 'North East' },
  { id: 2, name: 'B', regionName: 'North East' },
  { id: 3, name: 'C', regionName: 'Lake District' },
  { id: 4, name: 'D', regionName: 'Yorkshire' },
];

describe('lensRegion', () => {
  it('finds the served region by id, whatever the id\'s type', () => {
    expect(lensRegion(W(), 10).name).toBe('North East');
    expect(lensRegion(W(), '11').name).toBe('Lake District');
  });

  it('is null for no region asked for, an unknown one, or a payload with no regions', () => {
    expect(lensRegion(W(), null)).toBeNull();
    expect(lensRegion(W(), 99)).toBeNull();
    expect(lensRegion({ locationIds: [1] }, 10)).toBeNull();
  });
});

describe('lensCoverage', () => {
  it('is the served locationIds joined to the roster, by id and by name', () => {
    const out = lensCoverage({ warning: W(), locations: roster });
    expect([...out.ids].sort()).toEqual([1, 2, 3]);
    expect([...out.names].sort()).toEqual(['A', 'B', 'C']);
    expect(out.region).toBeNull();
  });

  it('narrows to the region when one is asked for', () => {
    const out = lensCoverage({ warning: W(), regionId: 10, locations: roster });
    expect([...out.names].sort()).toEqual(['A', 'B']);
    expect(out.region.name).toBe('North East');
  });

  it('falls back to the whole warning for a region the warning does not name', () => {
    expect(lensCoverage({ warning: W(), regionId: 99, locations: roster }).names.size).toBe(3);
  });

  it('matches ids as numbers and ignores a place not on the roster', () => {
    const out = lensCoverage({ warning: W({ locationIds: ['1', 77] }), locations: roster });
    expect([...out.names]).toEqual(['A']);
  });

  it('is empty for no warning or no roster', () => {
    expect(lensCoverage({ warning: null, locations: roster }).names.size).toBe(0);
    expect(lensCoverage({ warning: W(), locations: undefined }).names.size).toBe(0);
    expect(lensCoverage({ warning: W(), locations: [null, undefined] }).names.size).toBe(0);
  });
});

describe('warningOverlapsHorizon', () => {
  const NOW = new Date(`${DATE}T09:00:00Z`);
  const span = (from, to) => W({ validFrom: from, validTo: to });
  const overlaps = (w, today) => warningOverlapsHorizon(w, today, NOW);

  it('holds from today to T+3, UK dates', () => {
    expect(MAP_HORIZON_DAYS).toBe(3);
    expect(overlaps(span(`${DATE}T00:00:00Z`, `${DATE}T12:00:00Z`), DATE)).toBe(true);
    expect(overlaps(span('2026-10-25T10:00:00Z', '2026-10-26T10:00:00Z'), DATE)).toBe(true);
  });

  it('is false for a warning wholly before today or after T+3', () => {
    expect(overlaps(span('2026-10-20T00:00:00Z', '2026-10-21T20:00:00Z'), DATE)).toBe(false);
    expect(overlaps(span('2026-10-26T00:00:00Z', '2026-10-27T00:00:00Z'), DATE)).toBe(false);
  });

  it('reads the span on the UK calendar: 23:30Z in BST is already the next UK day', () => {
    // From 18 Oct the horizon ends on the 21st; 21 Oct 23:30Z is 00:30 on the 22nd in BST, so it starts after it
    // (its UTC date, the 21st, would wrongly say it overlaps).
    expect(overlaps(span('2026-10-21T23:30:00Z', '2026-10-23T10:00:00Z'), '2026-10-18')).toBe(false);
    expect(overlaps(span('2026-10-21T22:30:00Z', '2026-10-23T10:00:00Z'), '2026-10-18')).toBe(true);
  });

  it('is false for a warning that has already ended, even on today\'s date', () => {
    expect(overlaps(span(`${DATE}T00:00:00Z`, `${DATE}T05:00:00Z`), DATE)).toBe(false);
    expect(overlaps(span(`${DATE}T00:00:00Z`, `${DATE}T10:00:00Z`), DATE)).toBe(true);
  });

  it('is false for a warning with no usable span', () => {
    expect(overlaps({ validFrom: 'x', validTo: 'y' }, DATE)).toBe(false);
    expect(overlaps(null, DATE)).toBe(false);
  });
});

describe('warningDoorWindow', () => {
  it('starts on the warning\'s first day inside the horizon, at sunset', () => {
    expect(warningDoorWindow(W({ validFrom: '2026-10-24T08:00:00Z' }), DATE))
      .toEqual({ date: '2026-10-24', eventType: 'SUNSET' });
  });

  it('is today for a warning already running, and clamps to T+3', () => {
    expect(warningDoorWindow(W({ validFrom: '2026-10-20T08:00:00Z' }), DATE).date).toBe(DATE);
    expect(warningDoorWindow(W({ validFrom: '2026-11-20T08:00:00Z' }), DATE).date).toBe('2026-10-25');
  });

  it('is today for a warning with no readable start', () => {
    expect(warningDoorWindow({ validFrom: null }, DATE).date).toBe(DATE);
  });
});

describe('entryWindow', () => {
  const event = (date, eventType, extra = {}) => ({
    id: `${date}-${eventType}`, kind: 'solar', past: false, date, eventType, ...extra,
  });
  const rows = [event(DATE, 'SUNRISE'), event(DATE, 'SUNSET'), event(NEXT, 'SUNRISE'), event(NEXT, 'SUNSET')];
  const when = { sunrise: '06:30:00', sunset: '17:12:00' };
  const place = (id) => ({
    id,
    forecastsByDate: new Map([DATE, NEXT].map((d) => [d, {
      sunrise: { solarEventTime: `${d}T${when.sunrise}` },
      sunset: { solarEventTime: `${d}T${when.sunset}` },
    }])),
  });
  const args = (w, activeIndex) => ({
    served: response([w]), warningId: w.warningId, rows, activeIndex, locations: [place(1), place(2), place(3)],
  });

  it('keeps the window the warning applies to', () => {
    expect(entryWindow(args(W(), 1)).action).toBe('keep');
  });

  it('steps to the first window it applies to, in list order', () => {
    const w = W({ validFrom: `${NEXT}T00:00:00Z`, validTo: `${NEXT}T23:00:00Z` });
    const out = entryWindow(args(w, 1));
    expect(out.action).toBe('step');
    expect(out.row.id).toBe(`${NEXT}-SUNRISE`);
  });

  it('steps from no active window at all', () => {
    expect(entryWindow(args(W(), -1)).row.id).toBe(`${DATE}-SUNRISE`);
  });

  it('says none for a night-only warning, so the window stays', () => {
    const w = W({ validFrom: `${DATE}T01:00:00Z`, validTo: `${DATE}T03:00:00Z` });
    expect(entryWindow(args(w, 1))).toEqual({ action: 'none', row: null });
  });

  it('never steps to a past window or a night row', () => {
    const w = W({ validFrom: `${DATE}T00:00:00Z`, validTo: `${DATE}T23:00:00Z` });
    const gone = [event(DATE, 'SUNRISE', { past: true }), event(DATE, 'ASTRO', { kind: 'astro' })];
    const out = entryWindow({
      served: response([w]), warningId: 'w', rows: gone, activeIndex: -1, locations: [place(1)],
    });
    expect(out.action).toBe('none');
  });
});

describe('warningAppliesTo', () => {
  it('is the warning row\'s own test', () => {
    const scope = {
      event: { kind: 'solar', past: false, date: DATE, eventType: 'SUNSET' },
      locations: [{ id: 1, forecastsByDate: new Map([[DATE, { sunset: { solarEventTime: `${DATE}T17:12:00` } }]]) }],
    };
    expect(warningAppliesTo(response([W()]), 'w', scope)).toBe(true);
    expect(warningAppliesTo(response([W()]), 'other', scope)).toBe(false);
  });
});

describe('hiddenByFilters', () => {
  const locs = [
    { id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: 'C' }, { id: 4, name: 'D' }, { id: 5, name: 'E' },
  ];
  const base = {
    locations: locs,
    coveredIds: new Set([1, 2, 3, 4, 5]),
    drawnNames: new Set(['A']),
    ratingOf: (loc) => (loc.name === 'C' ? null : 4),
    isRuledOut: (loc) => loc.name === 'D',
    isGated: (loc) => loc.name === 'E',
  };

  it('counts covered places that are rated or ruled out, not gated and not drawn', () => {
    // A drawn; B rated and hidden (a filter); C unrated; D ruled out and hidden; E gated (held back for the role).
    expect(hiddenByFilters(base)).toBe(2);
  });

  it('ignores places outside the lens', () => {
    expect(hiddenByFilters({ ...base, coveredIds: new Set([3]) })).toBe(0);
  });

  it('treats a missing gated predicate as nothing gated', () => {
    const rest = { ...base };
    delete rest.isGated;
    expect(hiddenByFilters(rest)).toBe(3);
  });
});

describe('lensStripModel', () => {
  it('counts the served locationIds, singular and plural', () => {
    expect(lensStripModel({ warning: W(), applies: true }).text).toBe('3 places inside');
    expect(lensStripModel({ warning: W({ locationIds: [1] }), applies: true }).text).toBe('1 place inside');
  });

  it('adds the region\'s served count and the filters\' hidden count', () => {
    const out = lensStripModel({
      warning: W(), regionId: 10, applies: true, hidden: 2,
    });
    expect(out.regionText).toBe('2 in North East');
    expect(out.hiddenText).toBe('2 hidden by filters');
  });

  it('says nothing of hidden places when none are hidden, or of a region with no served count', () => {
    const out = lensStripModel({
      warning: W({ regions: [{ id: 10, name: 'North East' }] }), regionId: 10, applies: true,
    });
    expect(out.hiddenText).toBeNull();
    expect(out.regionText).toBeNull();
  });

  it('says it is not in force at this window, and drops the counts that would then mislead', () => {
    const out = lensStripModel({
      warning: W(), regionId: 10, applies: false, hidden: 3,
    });
    expect(out.text).toBe(NOT_IN_FORCE_LINE);
    expect(out.regionText).toBeNull();
    expect(out.hiddenText).toBeNull();
  });

  it('announces the warning in words, with the region when filtered', () => {
    expect(lensStripModel({ warning: W({ weatherTypes: ['RAIN'] }), applies: true }).announcement)
      .toBe('Showing 3 places inside the Yellow warning of rain');
    expect(lensStripModel({ warning: W({ weatherTypes: ['RAIN'] }), regionId: 11, applies: true }).announcement)
      .toBe('Showing 1 place inside the Yellow warning of rain, in Lake District');
  });

  it('copes with a warning that has no level to name', () => {
    expect(lensStripModel({ warning: { locationIds: [1] }, applies: true }).announcement)
      .toBe('Showing 1 place inside the warning');
  });
});

describe('regionWarningLines (the region labels, WG1)', () => {
  const REGS = [
    {
      id: 10, name: 'North East', placeCount: 9, totalPlaces: 31,
    },
    {
      id: 11, name: 'Lake District', placeCount: 1, totalPlaces: 4,
    },
    {
      id: 12, name: 'Untouched', placeCount: 0, totalPlaces: 8,
    },
  ];

  it('gives each covered region one line per warning, keyed by the region name, never one for a region with no covered place', () => {
    const lines = regionWarningLines([W({ weatherTypes: ['RAIN'], regions: REGS })]);
    expect([...lines.keys()]).toEqual(['North East', 'Lake District']);
    expect(lines.get('North East')).toEqual([{
      warningId: 'w', level: 'YELLOW', text: 'Warning: rain', name: 'Yellow warning of rain', covered: 9, total: 31,
    }]);
  });

  it("orders a region's lines most severe first, whatever order the warnings arrive in", () => {
    const yellow = W({
      warningId: 'y', level: 'YELLOW', weatherTypes: ['RAIN'], regions: REGS,
    });
    const amber = W({
      warningId: 'a', level: 'AMBER', weatherTypes: ['WIND'], regions: REGS,
    });
    expect(regionWarningLines([yellow, amber]).get('North East').map((l) => l.warningId)).toEqual(['a', 'y']);
    expect(regionWarningLines([amber, yellow]).get('North East').map((l) => l.warningId)).toEqual(['a', 'y']);
  });

  it('carries a null total when the payload has none (or one smaller than the covered count)', () => {
    const lines = regionWarningLines([W({
      weatherTypes: ['RAIN'],
      regions: [{ id: 1, name: 'A', placeCount: 3 }, {
        id: 2, name: 'B', placeCount: 3, totalPlaces: 2,
      }],
    })]);
    expect(lines.get('A')[0].total).toBeNull();
    expect(lines.get('B')[0].total).toBeNull();
  });

  it('is empty for nothing, for a warning with no level, and for a payload with no regions', () => {
    expect(regionWarningLines(null).size).toBe(0);
    expect(regionWarningLines([]).size).toBe(0);
    expect(regionWarningLines([W({ level: '', regions: REGS })]).size).toBe(0);
    expect(regionWarningLines([W({ regions: undefined })]).size).toBe(0);
    expect(regionWarningLines([W({ regions: [null, { id: 1, placeCount: 2 }] })]).size).toBe(0);
  });

  it('joins the roster by NAME: a served line sits under exactly the regionName lensCoverage matches', () => {
    const warn = W({ weatherTypes: ['RAIN'], regions: REGS });
    const { region, ids } = lensCoverage({ warning: warn, regionId: 10, locations: roster });
    expect(new Set(roster.map((r) => r.regionName)).has(region.name)).toBe(true);
    expect(regionWarningLines([warn]).has(region.name)).toBe(true);
    expect(ids).toEqual(new Set([1, 2]));
  });
});

describe('the words a region line speaks and prints', () => {
  it('speaks "9 of its 31 places" with a served total, "N places" without', () => {
    expect(regionWarningSentence({ name: 'Yellow warning of rain', covered: 9, total: 31 }, 'The Lake District'))
      .toBe('Yellow warning of rain covers 9 of its 31 places in The Lake District');
    expect(regionWarningSentence({ name: 'Yellow warning of rain', covered: 1, total: null }, 'Tyne'))
      .toBe('Yellow warning of rain covers 1 place in Tyne');
    expect(regionWarningSentence({ name: 'Yellow warning of rain', covered: 4, total: null }, 'Tyne'))
      .toBe('Yellow warning of rain covers 4 places in Tyne');
  });

  it('prints the count long for one warning and short for several', () => {
    expect(regionCountText({ covered: 9, total: 31 })).toBe('9 of 31 places');
    expect(regionCountText({ covered: 9, total: 31 }, { short: true })).toBe('9 of 31');
    expect(regionCountText({ covered: 1, total: null }, { short: true })).toBe('1 place');
    expect(regionCountText({ covered: 2, total: null })).toBe('2 places');
  });

  it('names a severe line only for Amber or Red', () => {
    expect(regionHasSevereWarning([{ level: 'YELLOW' }])).toBe(false);
    expect(regionHasSevereWarning([{ level: 'YELLOW' }, { level: 'amber' }])).toBe(true);
    expect(regionHasSevereWarning([{ level: 'RED' }])).toBe(true);
    expect(regionHasSevereWarning(null)).toBe(false);
  });
});

describe('whereSpoken (the spoken text of the row under a warning)', () => {
  it('speaks one sentence per covered region', () => {
    expect(whereSpoken(W({
      weatherTypes: ['RAIN'],
      regions: [{
        id: 1, name: 'A', placeCount: 2, totalPlaces: 5,
      }],
    }))).toBe('Yellow warning of rain covers 2 of its 5 places in A.');
  });

  it('falls back to naming the regions the plain way when the warning has no level and so no sentence', () => {
    expect(whereSpoken(W({ level: '', regions: REGIONS }))).toBe('Covers North East and Lake District.');
    expect(whereSpoken(W({
      level: '',
      regions: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: 'C' }],
    }))).toBe('Covers A, B and 1 more PhotoCast region.');
  });

  it('is empty when no region is named', () => {
    expect(whereSpoken(W({ regions: [] }))).toBe('');
    expect(whereSpoken(W({ regions: undefined }))).toBe('');
  });
});

describe('the warning lens at the edges of its served data', () => {
  const at = (iso) => new Date(iso);

  it('finds no region for a missing warning, or for a region that carries no id when none was asked for', () => {
    expect(lensRegion(null, 10)).toBeNull();
    expect(lensRegion({ regions: [{ id: null, name: 'Unkeyed' }] }, null)).toBeNull();
  });

  it('puts nothing inside a warning that names no places, even for a roster place with no id', () => {
    expect(lensCoverage({ warning: {}, locations: [{ name: 'No id' }] }).ids.size).toBe(0);
    expect(lensCoverage({ warning: W(), locations: null }).names.size).toBe(0);
  });

  it('does not offer a warning whose start or end is unreadable', () => {
    const now = at(`${DATE}T08:00:00Z`);
    expect(warningOverlapsHorizon(W({ validFrom: 'garbage' }), DATE, now)).toBe(false);
    expect(warningOverlapsHorizon(W({ validTo: 'garbage' }), DATE, now)).toBe(false);
  });

  it('still offers a warning at the very instant it ends, and not a moment later', () => {
    const w = W({ validTo: `${DATE}T12:00:00Z` });
    expect(warningOverlapsHorizon(w, DATE, at(`${DATE}T12:00:00Z`))).toBe(true);
    expect(warningOverlapsHorizon(w, DATE, at(`${DATE}T12:00:01Z`))).toBe(false);
  });

  it('opens today, at sunset, for a missing warning', () => {
    expect(warningDoorWindow(null, DATE)).toEqual({ date: DATE, eventType: 'SUNSET' });
  });

  it('counts no places and a bare sentence for a missing warning', () => {
    const out = lensStripModel({ warning: null, applies: true });
    expect(out.count).toBe(0);
    expect(out.text).toBe('0 places inside');
    expect(out.announcement).toBe('Showing 0 places inside the warning');
  });
});

describe('entryWindow: which window the lens opens on', () => {
  const event = (date, eventType) => ({
    id: `${date}-${eventType}`, kind: 'solar', past: false, date, eventType,
  });
  const rows = [event(DATE, 'SUNRISE'), event(DATE, 'SUNSET'), event(NEXT, 'SUNRISE'), event(NEXT, 'SUNSET')];
  const place = (id) => ({
    id,
    forecastsByDate: new Map([DATE, NEXT].map((d) => [d, {
      sunrise: { solarEventTime: `${d}T06:30:00` },
      sunset: { solarEventTime: `${d}T17:12:00` },
    }])),
  });
  const args = (w, activeIndex) => ({
    served: response([w]), warningId: w.warningId, rows, activeIndex, locations: [place(1), place(2)],
  });

  it('keeps the first window when that is the one on screen and the warning applies to it', () => {
    const out = entryWindow(args(W(), 0));
    expect(out.action).toBe('keep');
    expect(out.row).toBe(rows[0]);
  });

  it('skips the windows the warning does not apply to when it steps', () => {
    const w = W({ validFrom: `${NEXT}T00:00:00Z`, validTo: `${NEXT}T23:00:00Z` });
    const out = entryWindow(args(w, -1));
    expect(out.action).toBe('step');
    expect(out.row).toBe(rows[2]);
  });
});

describe('the region lines at their edges', () => {
  const region = (over = {}) => ({ id: 10, name: 'North East', placeCount: 2, totalPlaces: 5, ...over });

  it('lists a region\'s warnings most severe first, whatever order they were served in', () => {
    const yellow = W({ warningId: 'y', level: 'YELLOW', regions: [region()] });
    const red = W({ warningId: 'r', level: 'RED', regions: [region()] });
    const lines = regionWarningLines([yellow, red]).get('North East');
    expect(lines.map((l) => l.warningId)).toEqual(['r', 'y']);
  });

  it('keeps a served total that equals the covered count, and drops one that is smaller', () => {
    const equal = regionWarningLines([W({ regions: [region({ placeCount: 5, totalPlaces: 5 })] })]).get('North East');
    expect(equal[0].total).toBe(5);
    const smaller = regionWarningLines([W({ regions: [region({ placeCount: 5, totalPlaces: 4 })] })]).get('North East');
    expect(smaller[0].total).toBeNull();
  });

  it('draws nothing for a warning list that is not a list', () => {
    expect(regionWarningLines(null).size).toBe(0);
  });
});

describe('entryWindow: only an upcoming sunrise or sunset is stepped to', () => {
  const event = (date, eventType, over = {}) => ({
    id: `${date}-${eventType}`, kind: 'solar', past: false, date, eventType, ...over,
  });
  const place = {
    id: 1,
    forecastsByDate: new Map([[DATE, { sunset: { solarEventTime: `${DATE}T17:12:00` } }]]),
  };
  const inForce = () => W({ validFrom: `${DATE}T00:00:00Z`, validTo: `${DATE}T23:00:00Z` });
  const step = (first) => {
    const w = inForce();
    return entryWindow({
      served: response([w]), warningId: w.warningId, rows: [first, event(DATE, 'SUNSET')], activeIndex: -1,
      locations: [place],
    });
  };

  it.each([
    ['a row that is not a sunrise or sunset', { kind: 'astro' }],
    ['a window already past', { past: true }],
  ])('passes over %s that the warning also covers', (_what, over) => {
    const out = step(event(DATE, 'SUNSET', { id: 'first', ...over }));
    expect(out.action).toBe('step');
    expect(out.row.id).toBe(`${DATE}-SUNSET`);
  });
});

describe('regionWarningLines: holes in the served list', () => {
  it('passes over null warnings', () => {
    const region = { id: 10, name: 'North East', placeCount: 2, totalPlaces: 5 };
    const one = W({ warningId: 'a', regions: [region] });
    expect(regionWarningLines([null, one, undefined]).get('North East').map((l) => l.warningId)).toEqual(['a']);
  });
});
