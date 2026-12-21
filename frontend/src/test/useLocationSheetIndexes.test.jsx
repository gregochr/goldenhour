import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import useLocationSheetIndexes from '../hooks/useLocationSheetIndexes.js';

/**
 * The location sheet's eight memos (shell-app-split-plan.md W5): each value as an exact literal, which input change
 * recomputes it (one test per dependency, so a dropped dependency fails one), and that unchanged inputs keep identity.
 */
const BAMBURGH = { id: 1, name: 'Bamburgh', locationType: ['SEASCAPE'] };
const DERWENT = { id: 2, name: 'Derwent Water', locationType: ['LANDSCAPE', 'WILDLIFE'] };
const SPOT_BAMBURGH = { id: 1, name: 'Bamburgh', regionName: 'Northumberland' };
const SPOT_DERWENT = { id: 2, name: 'Derwent Water', regionName: 'Lakes' };
const REGION_NORTHUMBERLAND = { id: 10, name: 'Northumberland', enabled: true, baseName: 'Alnwick', baseLat: 55.4, baseLon: -1.7 };
const REGION_LAKES = { id: 11, name: 'Lakes', enabled: true, baseName: 'Keswick', baseLat: 54.6, baseLon: -3.1 };
const SLOT_BAMBURGH = {
  locationId: 1,
  locationName: 'Bamburgh',
  solarEventTime: '2026-12-22T08:05:00',
  displayVerdict: 'UNRATED',
  eclipse: { kind: 'TOTAL', phase: 'UMBRAL' },
};
const DAY = {
  date: '2026-12-22',
  eventSummaries: [{
    targetType: 'SUNRISE',
    window: { tideFacts: [{ locationId: 1, locationName: 'Bamburgh', tideState: 'HIGH', tideAligned: true }] },
    regions: [{
      regionName: 'Northumberland',
      confidence: 'HIGH',
      glossHeadline: 'Clear horizon',
      glossDetail: 'Thin high cloud',
      slots: [SLOT_BAMBURGH],
    }],
  }],
};
const DAY_OTHER = { ...DAY, date: '2026-12-23' };
const ROW_BAMBURGH = {
  date: '2026-12-22', targetType: 'SUNRISE', locationId: 1, locationName: 'Bamburgh', rating: 4, summary: ' Fiery ',
};
const ROW_DERWENT = { ...ROW_BAMBURGH, locationId: 2, locationName: 'Derwent Water', rating: 2, summary: 'Flat' };
const FAVOURITES_NONE = { status: 'ready', placeIds: new Set(), areaIds: new Set() };
const FAVOURITES_ONE = { status: 'ready', placeIds: new Set([1]), areaIds: new Set() };
const FAVOURITES_LOADING = { status: 'loading', placeIds: new Set([1]), areaIds: new Set([3]) };
const base = () => ({
  locations: [BAMBURGH, DERWENT],
  sheetSpot: null,
  briefing: { days: [DAY] },
  searchSeed: null,
  areaSheet: null,
  favouritesState: FAVOURITES_NONE,
  scoreRows: [ROW_BAMBURGH],
  regions: [REGION_NORTHUMBERLAND, REGION_LAKES],
  origin: null,
});
const run = (inputs) => renderHook((q) => useLocationSheetIndexes(q), { initialProps: inputs });
const open = () => ({ ...base(), sheetSpot: SPOT_BAMBURGH });

describe('useLocationSheetIndexes values', () => {
  it('typesByName maps each location name to its types', () => {
    const { typesByName } = run(base()).result.current;
    expect([...typesByName.entries()]).toEqual([['Bamburgh', ['SEASCAPE']], ['Derwent Water', ['LANDSCAPE', 'WILDLIFE']]]);
  });

  it('typesByName is empty with no roster', () => {
    expect(run({ ...base(), locations: null }).result.current.typesByName.size).toBe(0);
  });

  it('sheetGlossIndex is null while no sheet is open', () => {
    expect(run(base()).result.current.sheetGlossIndex).toBeNull();
  });

  it('sheetGlossIndex keys each region gloss by date, window and region while a sheet is open', () => {
    const { sheetGlossIndex } = run(open()).result.current;
    expect([...sheetGlossIndex.entries()]).toEqual([
      ['2026-12-22|SUNRISE|Northumberland', { headline: 'Clear horizon', detail: 'Thin high cloud' }],
    ]);
  });

  it('sheetLocation is null while no sheet is open', () => {
    expect(run(base()).result.current.sheetLocation).toBeNull();
  });

  it('sheetLocation is the roster record the open sheet names', () => {
    expect(run(open()).result.current.sheetLocation).toBe(BAMBURGH);
  });

  it('sheetLocation falls back to the name when the id matches no record', () => {
    const spot = { id: 99, name: 'Derwent Water', regionName: 'Lakes' };
    expect(run({ ...base(), sheetSpot: spot }).result.current.sheetLocation).toBe(DERWENT);
  });

  it('slotIndex is null while no sheet is open', () => {
    expect(run(base()).result.current.slotIndex).toBeNull();
  });

  it('slotIndex carries the slot event time and region confidence under the id key', () => {
    const entry = run(open()).result.current.slotIndex.byId.get('1|2026-12-22|SUNRISE');
    expect(entry).toEqual({
      eventTime: '2026-12-22T08:05:00',
      confidence: 'HIGH',
      displayVerdict: 'UNRATED',
      sky: null,
      lowCloudPercent: null,
      midCloudPercent: null,
      highCloudPercent: null,
      precipitationMm: null,
      temperatureCelsius: null,
      windSpeedMs: null,
    });
  });

  it('slotIndex carries the same entry under the name key', () => {
    const { slotIndex } = run(open()).result.current;
    expect(slotIndex.byName.get('Bamburgh|2026-12-22|SUNRISE')).toBe(slotIndex.byId.get('1|2026-12-22|SUNRISE'));
  });

  it('sheetTideAlignmentIndex is null while no sheet is open', () => {
    expect(run(base()).result.current.sheetTideAlignmentIndex).toBeNull();
  });

  it('sheetTideAlignmentIndex carries the served tide state and alignment under the id key', () => {
    const entry = run(open()).result.current.sheetTideAlignmentIndex.byId.get('1|2026-12-22|SUNRISE');
    expect(entry).toEqual({
      aligned: true,
      state: 'HIGH',
      onTheLight: null,
      phrase: null,
      level: null,
      direction: null,
      height: null,
      shortfall: null,
      fitPhrase: null,
      skyRating: null,
    });
  });

  it('sheetEclipseIndex is null while no sheet is open', () => {
    expect(run(base()).result.current.sheetEclipseIndex).toBeNull();
  });

  it('sheetEclipseIndex carries the served eclipse sight verbatim under the id key', () => {
    const entry = run(open()).result.current.sheetEclipseIndex.byId.get('1|2026-12-22|SUNRISE');
    expect(entry).toBe(SLOT_BAMBURGH.eclipse);
  });

  it('detailScoreIndex is null while nothing that reads it is open', () => {
    expect(run(base()).result.current.detailScoreIndex).toBeNull();
  });

  it('detailScoreIndex rates the raw rows id-first once a sheet is open', () => {
    const entry = run(open()).result.current.detailScoreIndex.byId.get('1|2026-12-22|SUNRISE');
    expect(entry.rating).toBe(4);
    expect(entry.summary).toBe('Fiery');
  });

  it('detailScoreIndex is built while Find holds a seed', () => {
    expect(run({ ...base(), searchSeed: '' }).result.current.detailScoreIndex.byId.size).toBe(1);
  });

  it('detailScoreIndex is built while an area sheet is open', () => {
    expect(run({ ...base(), areaSheet: { name: 'Lakes' } }).result.current.detailScoreIndex.byId.size).toBe(1);
  });

  it('detailScoreIndex is built when the watchlist holds a place', () => {
    expect(run({ ...base(), favouritesState: FAVOURITES_ONE }).result.current.detailScoreIndex.byId.size).toBe(1);
  });

  it('detailScoreIndex is not built for a watchlist that has not landed', () => {
    expect(run({ ...base(), favouritesState: FAVOURITES_LOADING }).result.current.detailScoreIndex).toBeNull();
  });

  it('detailScoreIndex is not built for an empty watchlist', () => {
    expect(run(base()).result.current.detailScoreIndex).toBeNull();
  });

  it('detailScoreIndex is built when the watchlist holds only an area', () => {
    const favouritesState = { status: 'ready', placeIds: new Set(), areaIds: new Set([3]) };
    expect(run({ ...base(), favouritesState }).result.current.detailScoreIndex.byId.size).toBe(1);
  });

  it('sheetPlanFrom is null while no sheet is open', () => {
    expect(run(base()).result.current.sheetPlanFrom).toBeNull();
  });

  it('sheetPlanFrom offers the place\'s own region as the origin, with no reason', () => {
    expect(run(open()).result.current.sheetPlanFrom).toEqual({
      name: 'Northumberland', reason: null, region: REGION_NORTHUMBERLAND,
    });
  });

  it('sheetPlanFrom says already planning from the region when it is the origin', () => {
    const origin = { id: 10, name: 'Northumberland' };
    expect(run({ ...open(), origin }).result.current.sheetPlanFrom).toEqual({
      name: 'Northumberland', reason: 'Already planning from Northumberland', region: null,
    });
  });

  it('sheetPlanFrom is null for a region the roster has never seen', () => {
    expect(run({ ...open(), regions: [REGION_LAKES] }).result.current.sheetPlanFrom).toBeNull();
  });
});

describe('useLocationSheetIndexes before the briefing has landed', () => {
  const waiting = () => ({ ...open(), briefing: null });

  it('sheetGlossIndex is empty with a sheet open and no briefing', () => {
    expect(run(waiting()).result.current.sheetGlossIndex.size).toBe(0);
  });

  it('slotIndex is empty with a sheet open and no briefing', () => {
    expect(run(waiting()).result.current.slotIndex.byId.size).toBe(0);
  });

  it('sheetTideAlignmentIndex is empty with a sheet open and no briefing', () => {
    expect(run(waiting()).result.current.sheetTideAlignmentIndex.byId.size).toBe(0);
  });

  it('sheetEclipseIndex is empty with a sheet open and no briefing', () => {
    expect(run(waiting()).result.current.sheetEclipseIndex.byId.size).toBe(0);
  });
});

describe('useLocationSheetIndexes recomputes on each single dependency', () => {
  const recomputes = (initial, change, key) => {
    const { result, rerender } = run(initial);
    const before = result.current[key];
    rerender({ ...initial, ...change });
    return { before, after: result.current[key] };
  };
  const CHANGED_DAYS = { briefing: { days: [DAY_OTHER] } };

  it.each([
    ['typesByName', 'locations', { locations: [DERWENT] }, base()],
    ['sheetGlossIndex', 'sheetSpot', { sheetSpot: SPOT_BAMBURGH }, base()],
    ['sheetGlossIndex', 'briefing.days', CHANGED_DAYS, open()],
    ['sheetLocation', 'sheetSpot', { sheetSpot: SPOT_DERWENT }, open()],
    ['sheetLocation', 'locations', { locations: [{ ...BAMBURGH }] }, open()],
    ['slotIndex', 'sheetSpot', { sheetSpot: SPOT_BAMBURGH }, base()],
    ['slotIndex', 'briefing.days', CHANGED_DAYS, open()],
    ['sheetTideAlignmentIndex', 'sheetSpot', { sheetSpot: SPOT_BAMBURGH }, base()],
    ['sheetTideAlignmentIndex', 'briefing.days', CHANGED_DAYS, open()],
    ['sheetEclipseIndex', 'sheetSpot', { sheetSpot: SPOT_BAMBURGH }, base()],
    ['sheetEclipseIndex', 'briefing.days', CHANGED_DAYS, open()],
    ['detailScoreIndex', 'sheetSpot', { sheetSpot: SPOT_BAMBURGH }, base()],
    ['detailScoreIndex', 'searchSeed', { searchSeed: 'derw' }, base()],
    ['detailScoreIndex', 'areaSheet', { areaSheet: { name: 'Lakes' } }, base()],
    ['detailScoreIndex', 'watchlistShown', { favouritesState: FAVOURITES_ONE }, base()],
    ['detailScoreIndex', 'scoreRows', { scoreRows: [ROW_DERWENT] }, open()],
    ['sheetPlanFrom', 'sheetSpot', { sheetSpot: SPOT_DERWENT }, open()],
    ['sheetPlanFrom', 'regions', { regions: [{ ...REGION_NORTHUMBERLAND, enabled: false }] }, open()],
    ['sheetPlanFrom', 'origin', { origin: { id: 10, name: 'Northumberland' } }, open()],
  ])('%s is recomputed when only %s changes', (key, _input, change, initial) => {
    const { before, after } = recomputes(initial, change, key);
    expect(after).not.toBe(before);
  });

  it('typesByName takes the new roster', () => {
    const { after } = recomputes(base(), { locations: [DERWENT] }, 'typesByName');
    expect([...after.keys()]).toEqual(['Derwent Water']);
  });

  it('sheetGlossIndex takes the new days', () => {
    const { after } = recomputes(open(), { briefing: { days: [DAY_OTHER] } }, 'sheetGlossIndex');
    expect([...after.keys()]).toEqual(['2026-12-23|SUNRISE|Northumberland']);
  });

  it('sheetLocation follows the sheet to the next place', () => {
    const { after } = recomputes(open(), { sheetSpot: SPOT_DERWENT }, 'sheetLocation');
    expect(after).toBe(DERWENT);
  });

  it('sheetLocation follows the roster to a replaced record', () => {
    const replacement = { ...BAMBURGH, locationType: ['WOODLAND'] };
    const { after } = recomputes(open(), { locations: [replacement] }, 'sheetLocation');
    expect(after).toBe(replacement);
  });

  it('slotIndex takes the new days', () => {
    const { after } = recomputes(open(), { briefing: { days: [DAY_OTHER] } }, 'slotIndex');
    expect([...after.byId.keys()]).toEqual(['1|2026-12-23|SUNRISE']);
  });

  it('detailScoreIndex takes the new rows', () => {
    const { after } = recomputes(open(), { scoreRows: [ROW_DERWENT] }, 'detailScoreIndex');
    expect([...after.byId.keys()]).toEqual(['2|2026-12-22|SUNRISE']);
  });

  it('sheetPlanFrom follows the sheet to the next place', () => {
    const { after } = recomputes(open(), { sheetSpot: SPOT_DERWENT }, 'sheetPlanFrom');
    expect(after.name).toBe('Lakes');
  });

  it('sheetPlanFrom follows the regions to a switched-off record', () => {
    const { after } = recomputes(open(), { regions: [{ ...REGION_NORTHUMBERLAND, enabled: false }] }, 'sheetPlanFrom');
    expect(after.reason).toBe('Northumberland is switched off');
  });
});

describe('useLocationSheetIndexes identity', () => {
  const KEYS = [
    'typesByName', 'sheetGlossIndex', 'sheetLocation', 'slotIndex', 'sheetTideAlignmentIndex', 'sheetEclipseIndex',
    'detailScoreIndex', 'sheetPlanFrom',
  ];

  it.each(KEYS)('%s keeps its identity when every input is unchanged', (key) => {
    const inputs = open();
    const { result, rerender } = run(inputs);
    const before = result.current[key];
    rerender({ ...inputs });
    expect(result.current[key]).toBe(before);
  });

  it.each(KEYS)('%s keeps its identity when the briefing object is new but its days are the same', (key) => {
    const inputs = open();
    const { result, rerender } = run(inputs);
    const before = result.current[key];
    rerender({ ...inputs, briefing: { days: inputs.briefing.days, generatedAt: 'later' } });
    expect(result.current[key]).toBe(before);
  });

  it('detailScoreIndex keeps its identity when the favourites state is replaced by an equal one', () => {
    const inputs = { ...base(), favouritesState: FAVOURITES_ONE };
    const { result, rerender } = run(inputs);
    const before = result.current.detailScoreIndex;
    rerender({ ...inputs, favouritesState: { status: 'ready', placeIds: new Set([1, 5]), areaIds: new Set() } });
    expect(result.current.detailScoreIndex).toBe(before);
  });
});
