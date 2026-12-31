import { describe, it, expect } from 'vitest';
// The named steps `resolveDoor`, `normalizeMapTrigger`, `outlierKeysOf` and `doorFromTrigger` are built from.
// Each is pinned on its own with exact values, one case per branch; the end-to-end behaviour stays pinned by
// mapDoor.test.js, mapDoorEdges.test.js and mapDoors.test.js.
import {
  addOutlierKeys, addEventSummaryOutlierKeys, resolveFixedKindDoor, furtherAheadMatches, furtherAheadTitle,
  regionCountLine, resolveFurtherAheadDoor, dayEventLine, labelDayLine, resolveLocationDoor,
  gatherCandidates, ratedPool, qualifyingSetDoor, multiRegionDoor, isMarkedOutlier, bestRated,
  bestUnmarkedRated, skippedAnOutlier, topNamedSpot, singleRegionDoor, resolveRegionOrEventDoor,
  normalizeHandoffObject, doorBase, doorKindFields, doorHandoffFields, doorFocusFields,
  doorPassthroughFields, doorFromTrigger,
} from '../utils/mapDoor.js';

const DATE = '2026-07-04';

// A spot with a sunset rating and a solar time (19:49Z is 20:49 in London in July).
function spot(name, regionName, rating, extra = {}) {
  return {
    name,
    regionName,
    lat: 54,
    lon: -1,
    enabled: true,
    locationType: ['LANDSCAPE'],
    forecastsByDate: new Map([[DATE, { sunset: { rating, solarEventTime: `${DATE}T19:49:00` } }]]),
    ...extra,
  };
}

const slotOf = (extra = {}) => ({
  date: DATE, eventType: 'SUNSET', briefingScores: new Map(), outlierKeys: null, ...extra,
});

describe('addOutlierKeys', () => {
  it('adds a name|date|targetType key for a slot marked exactly true', () => {
    const keys = new Set();
    addOutlierKeys(keys, [{ neighbourOutlier: true, locationName: 'A' }], DATE, 'SUNSET');
    expect([...keys]).toStrictEqual(['A|2026-07-04|SUNSET']);
  });

  it('skips slots that are not exactly true, have no name, or are null', () => {
    const keys = new Set();
    addOutlierKeys(keys, [
      { neighbourOutlier: 'TRUE', locationName: 'B' },
      { neighbourOutlier: false, locationName: 'C' },
      { locationName: 'D' },
      { neighbourOutlier: true, locationName: '' },
      { neighbourOutlier: true },
      null,
    ], DATE, 'SUNSET');
    expect([...keys]).toStrictEqual([]);
  });

  it('does nothing for a null or undefined slot list', () => {
    const keys = new Set();
    addOutlierKeys(keys, null, DATE, 'SUNSET');
    addOutlierKeys(keys, undefined, DATE, 'SUNSET');
    expect(keys.size).toBe(0);
  });
});

describe('addEventSummaryOutlierKeys', () => {
  it('keys every region\'s marked slots with the summary\'s own target type, in order', () => {
    const keys = new Set();
    addEventSummaryOutlierKeys(keys, {
      targetType: 'SUNRISE',
      regions: [
        { slots: [{ neighbourOutlier: true, locationName: 'A' }] },
        null,
        { slots: [{ neighbourOutlier: true, locationName: 'B' }] },
      ],
    }, DATE);
    expect([...keys]).toStrictEqual(['A|2026-07-04|SUNRISE', 'B|2026-07-04|SUNRISE']);
  });

  it('does nothing for a null summary or one without regions', () => {
    const keys = new Set();
    addEventSummaryOutlierKeys(keys, null, DATE);
    addEventSummaryOutlierKeys(keys, { targetType: 'SUNSET' }, DATE);
    expect(keys.size).toBe(0);
  });
});

describe('resolveFixedKindDoor', () => {
  it('resolves a warning to a bare window handoff', () => {
    expect(resolveFixedKindDoor({ kind: 'warning' }, DATE, 'SUNSET')).toStrictEqual({
      title: null, subLine: null, focus: null, handoff: { eventType: 'SUNSET', date: DATE },
    });
  });

  it('resolves an astro night to the ASTRO event, ignoring the trigger\'s own event type', () => {
    expect(resolveFixedKindDoor({ kind: 'astro' }, DATE, 'SUNSET')).toStrictEqual({
      title: null, subLine: null, focus: null, handoff: { eventType: 'ASTRO', date: DATE },
    });
  });

  it('resolves aurora to the "Aurora tonight" headline with the AURORA event', () => {
    expect(resolveFixedKindDoor({ kind: 'aurora' }, DATE, 'SUNSET')).toStrictEqual({
      title: 'Aurora tonight', subLine: null, focus: null, handoff: { eventType: 'AURORA', date: DATE },
    });
  });

  it('returns null for every other kind', () => {
    expect(resolveFixedKindDoor({ kind: 'region' }, DATE, 'SUNSET')).toBeNull();
    expect(resolveFixedKindDoor({ kind: 'further-ahead' }, DATE, 'SUNSET')).toBeNull();
    expect(resolveFixedKindDoor({}, DATE, 'SUNSET')).toBeNull();
  });
});

describe('furtherAheadMatches', () => {
  const dark = spot('Dark', 'North', 4, { bortleClass: 4 });
  const bright = spot('Bright', 'North', 4, { bortleClass: 5 });
  const unknown = spot('Unknown', 'North', 4, { bortleClass: null });
  const sea = spot('Sea', 'South', 4, { locationType: ['SEASCAPE', 'LANDSCAPE'] });
  const noType = spot('NoType', 'South', 4, { locationType: undefined });
  const all = [dark, bright, unknown, sea, noType];

  it('keeps spots at or under the Bortle threshold for a dark-sky trigger, dropping unknown classes', () => {
    expect(furtherAheadMatches({ darkSky: true }, all)).toStrictEqual([dark]);
  });

  it('lets darkSky win over filterAction', () => {
    expect(furtherAheadMatches({ darkSky: true, filterAction: 'SEASCAPE' }, all)).toStrictEqual([dark]);
  });

  it('keeps spots whose location types include the filter, tolerating a missing type list', () => {
    expect(furtherAheadMatches({ filterAction: 'SEASCAPE' }, all)).toStrictEqual([sea]);
  });

  it('returns the enabled list itself when nothing filters', () => {
    expect(furtherAheadMatches({}, all)).toBe(all);
  });
});

describe('furtherAheadTitle', () => {
  it('prefers the label over everything', () => {
    expect(furtherAheadTitle({ label: 'Coastal', darkSky: true, filterAction: 'SEASCAPE' })).toBe('Coastal');
  });

  it('names dark-sky spots when darkSky is set, even beside a filterAction', () => {
    expect(furtherAheadTitle({ darkSky: true, filterAction: 'SEASCAPE' })).toBe('Dark-sky spots');
  });

  it('falls back to the filterAction wording', () => {
    expect(furtherAheadTitle({ filterAction: 'SEASCAPE' })).toBe('SEASCAPE');
  });

  it('falls back to "Further ahead" with nothing at all, or an empty label', () => {
    expect(furtherAheadTitle({})).toBe('Further ahead');
    expect(furtherAheadTitle({ label: '' })).toBe('Further ahead');
  });
});

describe('regionCountLine', () => {
  it('is null when no spot has a region name', () => {
    expect(regionCountLine([])).toBeNull();
    expect(regionCountLine([{ regionName: null }, { regionName: '' }])).toBeNull();
  });

  it('is singular for one distinct region, however many spots share it', () => {
    expect(regionCountLine([{ regionName: 'North' }, { regionName: 'North' }])).toBe('1 region');
  });

  it('is plural for several distinct regions, ignoring unnamed ones', () => {
    expect(regionCountLine([{ regionName: 'North' }, { regionName: 'South' }, { regionName: null }]))
      .toBe('2 regions');
  });
});

describe('resolveFurtherAheadDoor', () => {
  const a = spot('A', 'North', 4, { lat: 54.1, lon: -1.1, locationType: ['SEASCAPE'] });
  const b = spot('B', 'South', 4, { lat: 55.1, lon: -2.1, locationType: ['LANDSCAPE'] });

  it('fits every spot without naming any when nothing filters', () => {
    expect(resolveFurtherAheadDoor({ kind: 'further-ahead', filterAction: null }, [a, b], DATE)).toStrictEqual({
      title: 'Further ahead',
      subLine: '2 regions',
      focus: { points: [[54.1, -1.1], [55.1, -2.1]] },
      handoff: { filterAction: null, darkSky: false, date: DATE },
    });
  });

  it('names the matching spots for a filterAction', () => {
    expect(resolveFurtherAheadDoor({ kind: 'further-ahead', filterAction: 'SEASCAPE' }, [a, b], DATE)).toStrictEqual({
      title: 'SEASCAPE',
      subLine: '1 region',
      focus: { points: [[54.1, -1.1]], names: ['A'] },
      handoff: { filterAction: 'SEASCAPE', darkSky: false, date: DATE },
    });
  });

  it('has no focus and no sub-line when nothing matches, and nulls the filterAction for dark sky', () => {
    expect(resolveFurtherAheadDoor(
      { kind: 'further-ahead', darkSky: true, filterAction: 'SEASCAPE' }, [a, b], DATE,
    )).toStrictEqual({
      title: 'Dark-sky spots',
      subLine: null,
      focus: null,
      handoff: { filterAction: null, darkSky: true, date: DATE },
    });
  });
});

describe('dayEventLine', () => {
  it('joins the day, the event word and the clock with spaces', () => {
    expect(dayEventLine('Sat', 'SUNSET', '20:49')).toBe('Sat sunset · 20:49');
    expect(dayEventLine('Today', 'SUNRISE', '05:10')).toBe('Today sunrise · 05:10');
  });

  it('drops the clock when there is none and the day when it is empty', () => {
    expect(dayEventLine('Sat', 'SUNSET', '')).toBe('Sat sunset');
    expect(dayEventLine('', 'SUNRISE', '05:10')).toBe('sunrise · 05:10');
  });

  it('lower-cases any other event word and tolerates a missing one', () => {
    expect(dayEventLine('Sat', 'HIGH_WATER', '')).toBe('Sat high_water');
    expect(dayEventLine('Sat', null, '')).toBe('Sat');
  });
});

describe('labelDayLine', () => {
  it('dot-joins the label and the day', () => {
    expect(labelDayLine('Elevated', 'Sat')).toBe('Elevated · Sat');
  });

  it('drops whichever part is empty', () => {
    expect(labelDayLine('Elevated', '')).toBe('Elevated');
    expect(labelDayLine(null, 'Sat')).toBe('Sat');
    expect(labelDayLine(null, '')).toBe('');
  });
});

describe('resolveLocationDoor', () => {
  const a = spot('A', 'North', 4);

  it('names the spot and gives its day, event and London clock time', () => {
    expect(resolveLocationDoor({ locationName: 'A' }, [a], slotOf(), 'Sat')).toStrictEqual({
      title: 'A',
      subLine: 'Sat sunset · 20:49',
      focus: null,
      handoff: { eventType: 'SUNSET', locationName: 'A', date: DATE },
    });
  });

  it('omits the clock for a spot that is not on the roster', () => {
    expect(resolveLocationDoor({ locationName: 'Gone' }, [a], slotOf(), 'Sat')).toStrictEqual({
      title: 'Gone',
      subLine: 'Sat sunset',
      focus: null,
      handoff: { eventType: 'SUNSET', locationName: 'Gone', date: DATE },
    });
  });
});

describe('gatherCandidates', () => {
  const n1 = spot('N1', 'North', 4);
  const s1 = spot('S1', 'South', 4);
  const n2 = spot('N2', 'North', 4);
  const all = [n1, s1, n2];

  it('narrows a region trigger to its region', () => {
    expect(gatherCandidates({ kind: 'region', region: 'North' }, all)).toStrictEqual([n1, n2]);
  });

  it('keeps every spot for an event trigger and for a region trigger with no region', () => {
    expect(gatherCandidates({ kind: 'event' }, all)).toBe(all);
    expect(gatherCandidates({ kind: 'region', region: null }, all)).toBe(all);
  });

  it('restricts to the named spots, in roster order', () => {
    expect(gatherCandidates({ kind: 'event', locationNames: ['N2', 'S1'] }, all)).toStrictEqual([s1, n2]);
  });

  it('falls back to the whole pool when none of the named spots is on the roster', () => {
    expect(gatherCandidates({ kind: 'event', locationNames: ['Gone'] }, all)).toBe(all);
  });

  it('ignores an empty or null locationNames', () => {
    expect(gatherCandidates({ kind: 'event', locationNames: [] }, all)).toBe(all);
    expect(gatherCandidates({ kind: 'event', locationNames: null }, all)).toBe(all);
  });
});

describe('ratedPool', () => {
  const a = spot('A', 'North', 4);
  const b = spot('B', 'North', null);
  const c = spot('C', 'North', 2);

  it('keeps only the rated spots, with their ratings, in order', () => {
    expect(ratedPool([a, b, c], slotOf())).toStrictEqual([{ loc: a, rating: 4 }, { loc: c, rating: 2 }]);
  });

  it('keeps every spot with a null rating when none is rated', () => {
    expect(ratedPool([b], slotOf())).toStrictEqual([{ loc: b, rating: null }]);
  });

  it('prefers the briefing score over the forecast rating', () => {
    const briefingScores = new Map([[`k|${DATE}|SUNSET|B`, { rating: 5 }]]);
    expect(ratedPool([a, b], slotOf({ briefingScores }))).toStrictEqual([{ loc: a, rating: 4 }, { loc: b, rating: 5 }]);
  });

  it('never rates the daylight High-water row', () => {
    expect(ratedPool([a], slotOf({ eventType: 'HIGH_WATER' }))).toStrictEqual([{ loc: a, rating: null }]);
  });

  it('is empty for no candidates', () => {
    expect(ratedPool([], slotOf())).toStrictEqual([]);
  });
});

describe('qualifyingSetDoor', () => {
  const a = spot('A', 'North', 4, { lat: 54.1, lon: -1.1 });
  const b = spot('B', 'North', 3, { lat: 54.2, lon: -1.2 });
  const g = {
    pool: [{ loc: a, rating: 4 }, { loc: b, rating: 3 }],
    titleRegion: 'North',
    filterAction: 'SEASCAPE',
    qualifyingNames: ['A', 'B'],
  };

  it('titles with the region, subtitles with label and day, and fits the named spots', () => {
    expect(qualifyingSetDoor({ label: 'Coastal' }, slotOf(), 'Sat', g)).toStrictEqual({
      title: 'North',
      subLine: 'Coastal · Sat',
      focus: { points: [[54.1, -1.1], [54.2, -1.2]], names: ['A', 'B'] },
      handoff: { eventType: 'SUNSET', date: DATE, filterAction: 'SEASCAPE' },
    });
  });

  it('titles with the label without a region, and "On the map" without either', () => {
    expect(qualifyingSetDoor({ label: 'Coastal' }, slotOf(), 'Sat', { ...g, titleRegion: null }).title)
      .toBe('Coastal');
    expect(qualifyingSetDoor({}, slotOf(), 'Sat', { ...g, titleRegion: null }).title).toBe('On the map');
  });

  it('has a null sub-line when there is neither label nor day', () => {
    expect(qualifyingSetDoor({}, slotOf(), '', g).subLine).toBeNull();
  });
});

describe('multiRegionDoor', () => {
  const a = spot('A', 'North', 4, { lat: 54.1, lon: -1.1 });
  const b = spot('B', 'South', 3, { lat: 55.1, lon: -2.1 });
  const g = {
    pool: [{ loc: a, rating: 4 }, { loc: b, rating: 3 }],
    regionsInvolved: new Set(['North', 'South']),
    time: '20:49',
  };

  it('counts the regions, carries the clock and fits every pin without naming any', () => {
    expect(multiRegionDoor(slotOf(), 'Sat', g)).toStrictEqual({
      title: 'Sat sunset',
      subLine: '2 regions · 20:49',
      focus: { points: [[54.1, -1.1], [55.1, -2.1]] },
      handoff: { eventType: 'SUNSET', date: DATE },
    });
  });

  it('drops the clock when there is none and trims the title when the day is empty', () => {
    const door = multiRegionDoor(slotOf({ eventType: 'SUNRISE' }), '', { ...g, time: '' });
    expect(door.title).toBe('sunrise');
    expect(door.subLine).toBe('2 regions');
  });
});

describe('isMarkedOutlier', () => {
  it('is true only for a spot whose name|date|event key the served briefing marked', () => {
    const marked = isMarkedOutlier(slotOf({ outlierKeys: new Set([`A|${DATE}|SUNSET`]) }));
    expect(marked({ name: 'A' })).toBe(true);
    expect(marked({ name: 'B' })).toBe(false);
  });

  it('does not match a mark for another date or event', () => {
    const keys = new Set([`A|2026-07-05|SUNSET`, `A|${DATE}|SUNRISE`]);
    expect(isMarkedOutlier(slotOf({ outlierKeys: keys }))({ name: 'A' })).toBe(false);
  });

  it('marks nothing when there are no keys', () => {
    expect(isMarkedOutlier(slotOf({ outlierKeys: null }))({ name: 'A' })).toBe(false);
    expect(isMarkedOutlier(slotOf({ outlierKeys: undefined }))({ name: 'A' })).toBe(false);
  });
});

describe('bestRated', () => {
  const a = { loc: { name: 'A' }, rating: 3 };
  const b = { loc: { name: 'B' }, rating: 5 };
  const c = { loc: { name: 'C' }, rating: 5 };
  const unrated = { loc: { name: 'U' }, rating: null };

  it('is null for an empty pool', () => {
    expect(bestRated([])).toBeNull();
  });

  it('picks the highest rating and the first of equals', () => {
    expect(bestRated([a, b, c])).toBe(b);
  });

  it('ranks an unrated entry below a rating of zero', () => {
    const zero = { loc: { name: 'Z' }, rating: 0 };
    expect(bestRated([unrated, zero])).toBe(zero);
  });

  it('returns the first entry when every entry is unrated', () => {
    expect(bestRated([unrated, { loc: { name: 'V' }, rating: null }])).toBe(unrated);
  });
});

describe('bestUnmarkedRated', () => {
  const a = { loc: { name: 'A' }, rating: 5 };
  const b = { loc: { name: 'B' }, rating: 4 };
  const c = { loc: { name: 'C' }, rating: 4 };
  const marked = (loc) => loc.name === 'A';

  it('skips marked entries', () => {
    expect(bestUnmarkedRated([a, b], marked)).toBe(b);
  });

  it('keeps the first of equal unmarked ratings', () => {
    expect(bestUnmarkedRated([b, c], marked)).toBe(b);
  });

  it('takes a later, higher unmarked entry', () => {
    const d = { loc: { name: 'D' }, rating: 5 };
    expect(bestUnmarkedRated([b, d], marked)).toBe(d);
  });

  it('is null when everything is marked or the pool is empty', () => {
    expect(bestUnmarkedRated([a], marked)).toBeNull();
    expect(bestUnmarkedRated([], marked)).toBeNull();
  });

  it('prefers a rated unmarked entry over an unrated one, whichever comes first', () => {
    const unrated = { loc: { name: 'U' }, rating: null };
    expect(bestUnmarkedRated([unrated, b], marked)).toBe(b);
    expect(bestUnmarkedRated([b, unrated], marked)).toBe(b);
  });

  it('ranks an unrated first entry below any rating, even a rating of 1 or 0', () => {
    const unrated = { loc: { name: 'U' }, rating: null };
    const one = { loc: { name: 'O' }, rating: 1 };
    const zero = { loc: { name: 'Z' }, rating: 0 };
    expect(bestUnmarkedRated([unrated, one], marked)).toBe(one);
    expect(bestUnmarkedRated([unrated, zero], marked)).toBe(zero);
  });
});

describe('skippedAnOutlier', () => {
  const rated = spot('Rated', 'North', 4);
  const unrated = spot('Unrated', 'North', null);
  const none = () => false;
  const only = (name) => (loc) => loc.name === name;

  it('is false when nothing is marked', () => {
    expect(skippedAnOutlier([rated], none, { rating: 4 }, slotOf())).toBe(false);
  });

  it('counts an unrated marked place as skipped', () => {
    expect(skippedAnOutlier([unrated], only('Unrated'), { rating: 4 }, slotOf())).toBe(true);
  });

  it('counts a marked place that ties the best unmarked spot as skipped', () => {
    expect(skippedAnOutlier([rated], only('Rated'), { rating: 4 }, slotOf())).toBe(true);
  });

  it('counts a marked place that beats the best unmarked spot as skipped', () => {
    expect(skippedAnOutlier([rated], only('Rated'), { rating: 3 }, slotOf())).toBe(true);
  });

  it('does not count a marked place rated below the best unmarked spot', () => {
    expect(skippedAnOutlier([rated], only('Rated'), { rating: 5 }, slotOf())).toBe(false);
  });

  it('treats a missing best unmarked spot as rating -1, so any rated marked place is skipped', () => {
    expect(skippedAnOutlier([spot('Zero', 'North', 0)], only('Zero'), null, slotOf())).toBe(true);
  });

  it('reads the rating from the briefing scores first', () => {
    const briefingScores = new Map([[`k|${DATE}|SUNSET|Rated`, { rating: 1 }]]);
    expect(skippedAnOutlier([rated], only('Rated'), { rating: 2 }, slotOf({ briefingScores }))).toBe(false);
  });
});

describe('topNamedSpot', () => {
  const key = (name) => `${name}|${DATE}|SUNSET`;
  const entry = (loc) => ({ loc, rating: loc.forecastsByDate.get(DATE).sunset.rating });

  it('names the best spot when no outlier is marked', () => {
    const a = spot('A', 'North', 4);
    const b = spot('B', 'North', 2);
    const pool = [entry(a), entry(b)];
    expect(topNamedSpot([a, b], pool, slotOf())).toBe(pool[0]);
  });

  it('skips a marked best spot and names the next one when it clears the floor', () => {
    const a = spot('A', 'North', 5);
    const b = spot('B', 'North', 4);
    const pool = [entry(a), entry(b)];
    expect(topNamedSpot([a, b], pool, slotOf({ outlierKeys: new Set([key('A')]) }))).toBe(pool[1]);
  });

  it('names the next spot at exactly the floor (3)', () => {
    const a = spot('A', 'North', 5);
    const b = spot('B', 'North', 3);
    const pool = [entry(a), entry(b)];
    expect(topNamedSpot([a, b], pool, slotOf({ outlierKeys: new Set([key('A')]) }))).toBe(pool[1]);
  });

  it('names nothing when the next spot is below the floor', () => {
    const a = spot('A', 'North', 5);
    const b = spot('B', 'North', 2);
    const pool = [entry(a), entry(b)];
    expect(topNamedSpot([a, b], pool, slotOf({ outlierKeys: new Set([key('A')]) }))).toBeNull();
  });

  it('names nothing when every spot is marked', () => {
    const a = spot('A', 'North', 5);
    expect(topNamedSpot([a], [entry(a)], slotOf({ outlierKeys: new Set([key('A')]) }))).toBeNull();
  });

  it('still names the best spot when the marked one is rated below it', () => {
    const a = spot('A', 'North', 2);
    const b = spot('B', 'North', 4);
    const pool = [entry(a), entry(b)];
    expect(topNamedSpot([a, b], pool, slotOf({ outlierKeys: new Set([key('A')]) }))).toBe(pool[1]);
  });

  it('counts a marked, unrated place missing from the pool as skipped', () => {
    const a = spot('A', 'North', null);
    const b = spot('B', 'North', 4);
    const c = spot('C', 'North', 2);
    const outlierKeys = new Set([key('A')]);
    expect(topNamedSpot([a, b], [entry(b)], slotOf({ outlierKeys }))).toStrictEqual(entry(b));
    expect(topNamedSpot([a, c], [entry(c)], slotOf({ outlierKeys }))).toBeNull();
  });

  it('names nothing when a skip leaves an unrated best unmarked spot', () => {
    const a = spot('A', 'North', null);
    const b = spot('B', 'North', null);
    const pool = [{ loc: a, rating: null }, { loc: b, rating: null }];
    expect(topNamedSpot([a, b], pool, slotOf({ outlierKeys: new Set([key('A')]) }))).toBeNull();
  });

  it('names an unrated best unmarked spot when nothing was skipped', () => {
    const b = spot('B', 'North', null);
    const pool = [{ loc: b, rating: null }];
    expect(topNamedSpot([b], pool, slotOf())).toBe(pool[0]);
  });
});

describe('singleRegionDoor', () => {
  const a = spot('A', 'North', 4);
  const b = spot('B', 'South', 2);
  const pool = [{ loc: a, rating: 4 }, { loc: b, rating: 2 }];
  const g = {
    candidates: [a, b], pool, titleRegion: 'North', filterAction: null, qualifyingNames: null, time: '20:49',
  };

  it('opens the top spot, titled by the region, with the day, event and clock sub-line', () => {
    expect(singleRegionDoor({ label: null }, slotOf(), 'Sat', g)).toStrictEqual({
      title: 'North',
      subLine: 'Sat sunset · 20:49',
      focus: null,
      handoff: { eventType: 'SUNSET', locationName: 'A', date: DATE, filterAction: null },
    });
  });

  it('uses the label and day as the sub-line when the trigger has a label', () => {
    expect(singleRegionDoor({ label: 'Hot' }, slotOf(), 'Sat', g).subLine).toBe('Hot · Sat');
  });

  it('restricts the markers to the qualifying names when it has them', () => {
    expect(singleRegionDoor({}, slotOf(), 'Sat', { ...g, qualifyingNames: ['A'] }).focus)
      .toStrictEqual({ names: ['A'] });
  });

  it('titles by the best spot\'s region when the trigger names none', () => {
    expect(singleRegionDoor({}, slotOf(), 'Sat', { ...g, titleRegion: null }).title).toBe('North');
  });

  it('falls back to the region handoff when no spot may be named', () => {
    const outlierKeys = new Set([`A|${DATE}|SUNSET`]);
    expect(singleRegionDoor({}, slotOf({ outlierKeys }), 'Sat', { ...g, filterAction: 'SEASCAPE' }).handoff)
      .toStrictEqual({ eventType: 'SUNSET', region: 'North', date: DATE, filterAction: 'SEASCAPE' });
  });

  it('titles by the top spot\'s name when there is no region anywhere', () => {
    const lone = spot('Lone', null, 4);
    const door = singleRegionDoor({}, slotOf(), 'Sat', {
      ...g, candidates: [lone], pool: [{ loc: lone, rating: 4 }], titleRegion: null,
    });
    expect(door.title).toBe('Lone');
    expect(door.handoff).toStrictEqual({ eventType: 'SUNSET', locationName: 'Lone', date: DATE, filterAction: null });
  });

  it('titles "On the map" when there is no region and no spot to name', () => {
    const door = singleRegionDoor({}, slotOf(), 'Sat', {
      ...g, candidates: [], pool: [], titleRegion: null,
    });
    expect(door.title).toBe('On the map');
    expect(door.handoff).toStrictEqual({ eventType: 'SUNSET', region: '', date: DATE, filterAction: null });
  });
});

describe('resolveRegionOrEventDoor', () => {
  const a = spot('A', 'North', 4, { lat: 54.1, lon: -1.1 });
  const b = spot('B', 'North', 3, { lat: 54.2, lon: -1.2 });
  const c = spot('C', 'South', 5, { lat: 55.1, lon: -2.1 });
  const roster = [a, b, c];

  it('shows a qualifying set of several spots, fitted and named', () => {
    const trigger = {
      kind: 'region', region: 'North', locationNames: ['A', 'B'], label: 'Elevated', filterAction: 'SEASCAPE',
    };
    expect(resolveRegionOrEventDoor(trigger, roster, slotOf(), 'Sat')).toStrictEqual({
      title: 'North',
      subLine: 'Elevated · Sat',
      focus: { points: [[54.1, -1.1], [54.2, -1.2]], names: ['A', 'B'] },
      handoff: { eventType: 'SUNSET', date: DATE, filterAction: 'SEASCAPE' },
    });
  });

  it('fits every rated pin of a multi-region event without opening a spot', () => {
    expect(resolveRegionOrEventDoor({ kind: 'event' }, roster, slotOf(), 'Sat')).toStrictEqual({
      title: 'Sat sunset',
      subLine: '2 regions · 20:49',
      focus: { points: [[54.1, -1.1], [54.2, -1.2], [55.1, -2.1]] },
      handoff: { eventType: 'SUNSET', date: DATE },
    });
  });

  it('opens the top spot of a single region', () => {
    expect(resolveRegionOrEventDoor({ kind: 'region', region: 'North' }, roster, slotOf(), 'Sat')).toStrictEqual({
      title: 'North',
      subLine: 'Sat sunset · 20:49',
      focus: null,
      handoff: { eventType: 'SUNSET', locationName: 'A', date: DATE, filterAction: null },
    });
  });

  it('restricts the markers to one qualifying spot without fitting points', () => {
    // A set of one is named: it is what the press asked for, unlike a bare sunrise or sunset.
    const door = resolveRegionOrEventDoor({ kind: 'event', locationNames: ['C'] }, roster, slotOf(), 'Sat');
    expect(door.focus).toStrictEqual({ names: ['C'] });
    expect(door.title).toBe('South');
    expect(door.handoff).toStrictEqual({ eventType: 'SUNSET', locationName: 'C', date: DATE, filterAction: null });
  });

  it('keeps a region trigger single-region even when the rest of the roster spans regions', () => {
    const door = resolveRegionOrEventDoor({ kind: 'region', region: 'South' }, roster, slotOf(), 'Sat');
    expect(door.handoff.locationName).toBe('C');
  });

  it('falls back to unrated spots when nothing is rated, with no clock when the first has no time', () => {
    const bare = spot('Bare', 'North', null, { forecastsByDate: new Map() });
    expect(resolveRegionOrEventDoor({ kind: 'region', region: 'North' }, [bare], slotOf(), 'Sat')).toStrictEqual({
      title: 'North',
      subLine: 'Sat sunset',
      focus: null,
      handoff: { eventType: 'SUNSET', locationName: 'Bare', date: DATE, filterAction: null },
    });
  });
});

describe('normalizeHandoffObject', () => {
  it('turns kind aurora and astro into a date-only trigger', () => {
    expect(normalizeHandoffObject({ kind: 'aurora', date: DATE, eventType: 'X' }))
      .toStrictEqual({ kind: 'aurora', date: DATE });
    expect(normalizeHandoffObject({ kind: 'astro', date: DATE, eventType: 'X' }))
      .toStrictEqual({ kind: 'astro', date: DATE });
  });

  it('carries a warning\'s id, region and window, defaulting the region to null', () => {
    expect(normalizeHandoffObject({
      kind: 'warning', date: DATE, eventType: 'SUNSET', warningId: 7, regionId: 3,
    })).toStrictEqual({ kind: 'warning', date: DATE, eventType: 'SUNSET', warningId: 7, regionId: 3 });
    expect(normalizeHandoffObject({ kind: 'warning', date: DATE, eventType: 'SUNSET', warningId: 7 }))
      .toStrictEqual({ kind: 'warning', date: DATE, eventType: 'SUNSET', warningId: 7, regionId: null });
  });

  it('turns further-ahead into a trigger with null defaults and a boolean darkSky', () => {
    expect(normalizeHandoffObject({ kind: 'further-ahead', date: DATE })).toStrictEqual({
      kind: 'further-ahead', filterAction: null, darkSky: false, label: null, date: DATE,
    });
    expect(normalizeHandoffObject({
      kind: 'further-ahead', date: DATE, filterAction: 'SEASCAPE', darkSky: 1, label: 'Coastal',
    })).toStrictEqual({ kind: 'further-ahead', filterAction: 'SEASCAPE', darkSky: true, label: 'Coastal', date: DATE });
  });

  it('turns an event object into an event trigger with topicType only when truthy, and no frame', () => {
    expect(normalizeHandoffObject({ kind: 'event', date: DATE, eventType: 'SUNSET' }))
      .toStrictEqual({ kind: 'event', date: DATE, eventType: 'SUNSET' });
    expect(normalizeHandoffObject({
      kind: 'event', date: DATE, eventType: 'SUNSET', topicType: 'INVERSION', frame: 'home',
    })).toStrictEqual({ kind: 'event', date: DATE, eventType: 'SUNSET', topicType: 'INVERSION' });
    expect(normalizeHandoffObject({ kind: 'event', date: DATE, eventType: 'SUNSET', topicType: '', frame: null }))
      .toStrictEqual({ kind: 'event', date: DATE, eventType: 'SUNSET' });
  });

  it('turns a bare region object into a region trigger with null defaults', () => {
    expect(normalizeHandoffObject({ region: 'North', date: DATE, eventType: 'SUNSET' })).toStrictEqual({
      kind: 'region',
      region: 'North',
      date: DATE,
      eventType: 'SUNSET',
      locationNames: null,
      label: null,
      filterAction: null,
    });
    expect(normalizeHandoffObject({
      region: 'North', date: DATE, eventType: 'SUNSET', locationNames: ['A'], label: 'Hot', filterAction: 'X',
    })).toStrictEqual({
      kind: 'region',
      region: 'North',
      date: DATE,
      eventType: 'SUNSET',
      locationNames: ['A'],
      label: 'Hot',
      filterAction: 'X',
    });
  });

  it('lets a named kind win over a region field', () => {
    expect(normalizeHandoffObject({ kind: 'aurora', region: 'North', date: DATE }))
      .toStrictEqual({ kind: 'aurora', date: DATE });
  });

  it('is null for an object with no recognised kind and no region', () => {
    expect(normalizeHandoffObject({ date: DATE })).toBeNull();
    expect(normalizeHandoffObject({ kind: 'topic', region: '' })).toBeNull();
    expect(normalizeHandoffObject({ kind: 'constructor' })).toBeNull();
  });
});

describe('doorBase', () => {
  it('carries the window and the handoff\'s event and spot', () => {
    expect(doorBase({ date: DATE, kind: 'event' }, { eventType: 'SUNSET', locationName: 'A' }))
      .toStrictEqual({ date: DATE, targetType: 'SUNSET', region: null, locationName: 'A' });
  });

  it('defaults an empty handoff to nulls and keeps the trigger date', () => {
    expect(doorBase({ date: DATE, kind: 'event' }, {}))
      .toStrictEqual({ date: DATE, targetType: null, region: null, locationName: null });
  });

  it('keeps a region trigger\'s region when the handoff names none', () => {
    expect(doorBase({ date: DATE, kind: 'region', region: 'North' }, { locationName: 'A' }).region).toBe('North');
    expect(doorBase({ date: DATE, kind: 'region' }, {}).region).toBeNull();
  });

  it('prefers the handoff\'s region and ignores a non-region trigger\'s', () => {
    expect(doorBase({ date: DATE, kind: 'region', region: 'North' }, { region: 'South' }).region).toBe('South');
    expect(doorBase({ date: DATE, kind: 'event', region: 'North' }, {}).region).toBeNull();
  });
});

describe('doorKindFields', () => {
  it('gives aurora and astro triggers a night', () => {
    expect(doorKindFields({ kind: 'aurora', date: DATE })).toStrictEqual({ night: { date: DATE, layer: 'AURORA' } });
    expect(doorKindFields({ kind: 'astro', date: DATE })).toStrictEqual({ night: { date: DATE, layer: 'ASTRO' } });
  });

  it('gives a warning its filter, defaulting the region id to null', () => {
    expect(doorKindFields({ kind: 'warning', warningId: 7, regionId: 3 }))
      .toStrictEqual({ warnFilter: { warningId: 7, regionId: 3 } });
    expect(doorKindFields({ kind: 'warning', warningId: 7 }))
      .toStrictEqual({ warnFilter: { warningId: 7, regionId: null } });
  });

  it('gives every other kind nothing', () => {
    expect(doorKindFields({ kind: 'region' })).toStrictEqual({});
    expect(doorKindFields({ kind: 'event' })).toStrictEqual({});
  });
});

describe('doorHandoffFields', () => {
  it('carries a truthy filterAction and darkSky from the handoff', () => {
    expect(doorHandoffFields({ kind: 'further-ahead' }, { filterAction: 'SEASCAPE', darkSky: true }, null))
      .toStrictEqual({ filterAction: 'SEASCAPE', darkSky: true });
  });

  it('omits a falsy filterAction and darkSky', () => {
    expect(doorHandoffFields({ kind: 'event' }, { filterAction: null, darkSky: false }, null)).toStrictEqual({});
  });

  it('carries topicType for an event trigger only', () => {
    expect(doorHandoffFields({ kind: 'event', topicType: 'INVERSION' }, {}, null))
      .toStrictEqual({ topicType: 'INVERSION' });
    expect(doorHandoffFields({ kind: 'region', topicType: 'INVERSION' }, {}, null)).toStrictEqual({});
    expect(doorHandoffFields({ kind: 'event', topicType: '' }, {}, null)).toStrictEqual({});
  });

  it('carries the frame only when the door resolved a single place', () => {
    expect(doorHandoffFields({ kind: 'event', frame: 'home' }, {}, 'A')).toStrictEqual({ frame: 'home' });
    expect(doorHandoffFields({ kind: 'event', frame: 'home' }, {}, null)).toStrictEqual({});
    expect(doorHandoffFields({ kind: 'event' }, {}, 'A')).toStrictEqual({});
  });

  it('keeps the fields in filterAction, topicType, darkSky, frame order', () => {
    const fields = doorHandoffFields(
      { kind: 'event', topicType: 'T', frame: 'home' }, { filterAction: 'F', darkSky: true }, 'A',
    );
    expect(Object.keys(fields)).toStrictEqual(['filterAction', 'topicType', 'darkSky', 'frame']);
  });
});

describe('doorFocusFields', () => {
  it('carries non-empty names and points', () => {
    expect(doorFocusFields({ names: ['A'], points: [[1, 2]] }))
      .toStrictEqual({ focusNames: ['A'], focusPoints: [[1, 2]] });
  });

  it('omits empty lists', () => {
    expect(doorFocusFields({ names: [], points: [] })).toStrictEqual({});
  });

  it('carries names alone and points alone', () => {
    expect(doorFocusFields({ names: ['A'] })).toStrictEqual({ focusNames: ['A'] });
    expect(doorFocusFields({ points: [[1, 2]] })).toStrictEqual({ focusPoints: [[1, 2]] });
  });

  it('is empty for a null or undefined focus', () => {
    expect(doorFocusFields(null)).toStrictEqual({});
    expect(doorFocusFields(undefined)).toStrictEqual({});
  });
});

describe('doorPassthroughFields', () => {
  it('copies each wrapper key the trigger carries, including null and false', () => {
    expect(doorPassthroughFields({ minRating: 3, limitMinutes: null, inPlace: false }))
      .toStrictEqual({ minRating: 3, limitMinutes: null, inPlace: false });
  });

  it('leaves absent and undefined keys out', () => {
    expect(doorPassthroughFields({ minRating: undefined, date: DATE })).toStrictEqual({});
  });

  it('copies one key on its own', () => {
    expect(doorPassthroughFields({ inPlace: true })).toStrictEqual({ inPlace: true });
    expect(doorPassthroughFields({ limitMinutes: 45 })).toStrictEqual({ limitMinutes: 45 });
  });
});

describe('doorFromTrigger key order', () => {
  const ctx = {
    locations: [spot('A', 'North', 4), spot('C', 'South', 5)],
    briefingScores: new Map(),
    todayStr: '2026-07-01',
    tomorrowStr: '2026-07-02',
  };

  it('orders a single-spot event door: base, handoff fields, focus, then the wrapper passthrough', () => {
    const door = doorFromTrigger({
      kind: 'event',
      date: DATE,
      eventType: 'SUNSET',
      locationNames: ['C'],
      topicType: 'INVERSION',
      frame: 'home',
      minRating: 3,
      limitMinutes: null,
      inPlace: true,
    }, ctx);
    expect(Object.keys(door)).toStrictEqual([
      'date', 'targetType', 'region', 'locationName', 'topicType', 'frame', 'focusNames',
      'minRating', 'limitMinutes', 'inPlace',
    ]);
  });

  it('has only the four base keys for a plain region door', () => {
    const door = doorFromTrigger({ kind: 'region', region: 'North', date: DATE, eventType: 'SUNSET' }, ctx);
    expect(Object.keys(door)).toStrictEqual(['date', 'targetType', 'region', 'locationName']);
  });

  it('puts the night right after the base for an aurora door, and the filter for a warning door', () => {
    expect(Object.keys(doorFromTrigger({ kind: 'aurora', date: DATE }, ctx)))
      .toStrictEqual(['date', 'targetType', 'region', 'locationName', 'night']);
    expect(Object.keys(doorFromTrigger({ kind: 'warning', date: DATE, eventType: 'SUNSET', warningId: 1 }, ctx)))
      .toStrictEqual(['date', 'targetType', 'region', 'locationName', 'warnFilter']);
  });

  it('orders a further-ahead door: base, filterAction, darkSky, focusNames, focusPoints', () => {
    const door = doorFromTrigger({ kind: 'further-ahead', date: DATE, filterAction: 'LANDSCAPE' }, ctx);
    expect(Object.keys(door)).toStrictEqual([
      'date', 'targetType', 'region', 'locationName', 'filterAction', 'focusNames', 'focusPoints',
    ]);
  });
});
