import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import useLocationSheetIndexes from '../hooks/useLocationSheetIndexes.js';

/**
 * The shell's two index memos (shell-app-split-plan.md W5): each value as an exact literal, which input change
 * recomputes it (one test per dependency, so a dropped dependency fails one), and that unchanged inputs keep identity.
 */
const BAMBURGH = { id: 1, name: 'Bamburgh', locationType: ['SEASCAPE'] };
const DERWENT = { id: 2, name: 'Derwent Water', locationType: ['LANDSCAPE', 'WILDLIFE'] };
const ROW_BAMBURGH = {
  date: '2026-12-22', targetType: 'SUNRISE', locationId: 1, locationName: 'Bamburgh', rating: 4, summary: ' Fiery ',
};
const ROW_DERWENT = { ...ROW_BAMBURGH, locationId: 2, locationName: 'Derwent Water', rating: 2, summary: 'Flat' };
const FAVOURITES_NONE = { status: 'ready', placeIds: new Set(), areaIds: new Set() };
const FAVOURITES_ONE = { status: 'ready', placeIds: new Set([1]), areaIds: new Set() };
const FAVOURITES_LOADING = { status: 'loading', placeIds: new Set([1]), areaIds: new Set([3]) };
const base = () => ({
  locations: [BAMBURGH, DERWENT],
  searchSeed: null,
  areaSheet: null,
  favouritesState: FAVOURITES_NONE,
  scoreRows: [ROW_BAMBURGH],
});
const run = (inputs) => renderHook((q) => useLocationSheetIndexes(q), { initialProps: inputs });

describe('useLocationSheetIndexes values', () => {
  it('typesByName maps each location name to its types', () => {
    const { typesByName } = run(base()).result.current;
    expect([...typesByName.entries()]).toEqual([['Bamburgh', ['SEASCAPE']], ['Derwent Water', ['LANDSCAPE', 'WILDLIFE']]]);
  });

  it('typesByName is empty with no roster', () => {
    expect(run({ ...base(), locations: null }).result.current.typesByName.size).toBe(0);
  });

  it('detailScoreIndex is null while nothing that reads it is open', () => {
    expect(run(base()).result.current.detailScoreIndex).toBeNull();
  });

  it('detailScoreIndex joins a row to its place by id when the name has since changed', () => {
    const scoreRows = [{ ...ROW_BAMBURGH, locationName: 'Bamburgh Castle' }];
    const entry = run({ ...base(), searchSeed: '', scoreRows }).result.current.detailScoreIndex.byId.get('1|2026-12-22|SUNRISE');
    expect(entry).toEqual({
      rating: 4,
      displayVerdict: null,
      triageReason: null,
      summary: 'Fiery',
      fierySky: null,
      goldenHour: null,
      evaluatedAt: null,
      evaluationModel: null,
      goldenHourStart: null,
      goldenHourEnd: null,
      blueHourStart: null,
      blueHourEnd: null,
    });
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

  it('detailScoreIndex is not built for a watchlist that landed empty', () => {
    const favouritesState = { status: 'ready', placeIds: new Set(), areaIds: new Set() };
    expect(run({ ...base(), favouritesState }).result.current.detailScoreIndex).toBeNull();
  });

  it('detailScoreIndex is built when the watchlist holds only an area', () => {
    const favouritesState = { status: 'ready', placeIds: new Set(), areaIds: new Set([3]) };
    expect(run({ ...base(), favouritesState }).result.current.detailScoreIndex.byId.size).toBe(1);
  });
});

describe('useLocationSheetIndexes recomputes on each single dependency', () => {
  const byIdKeys = (index) => [...index.byId.keys()];
  const mapKeys = (map) => [...map.keys()];
  const TODAY_KEY = ['1|2026-12-22|SUNRISE'];

  it.each([
    ['typesByName', 'locations', { locations: [DERWENT] }, base(), mapKeys, ['Derwent Water']],
    ['detailScoreIndex', 'searchSeed', { searchSeed: 'derw' }, base(), byIdKeys, TODAY_KEY],
    ['detailScoreIndex', 'areaSheet', { areaSheet: { name: 'Lakes' } }, base(), byIdKeys, TODAY_KEY],
    ['detailScoreIndex', 'watchlistShown', { favouritesState: FAVOURITES_ONE }, base(), byIdKeys, TODAY_KEY],
    ['detailScoreIndex', 'scoreRows', { scoreRows: [ROW_DERWENT] }, { ...base(), searchSeed: '' }, byIdKeys,
      ['2|2026-12-22|SUNRISE']],
  ])('%s is recomputed when only %s changes', (...row) => {
    const [key, , change, initial, read, expected] = row;
    const { result, rerender } = run(initial);
    const before = result.current[key];
    rerender({ ...initial, ...change });
    expect(result.current[key]).not.toBe(before);
    expect(read(result.current[key])).toEqual(expected);
  });
});

describe('useLocationSheetIndexes identity', () => {
  const KEYS = ['typesByName', 'detailScoreIndex'];
  const keepsIdentity = (initial, next, key) => {
    const { result, rerender } = run(initial);
    const before = result.current[key];
    rerender(next);
    return result.current[key] === before;
  };

  it.each(KEYS)('%s keeps its identity when every input is unchanged', (key) => {
    const inputs = { ...base(), searchSeed: '' };
    expect(keepsIdentity(inputs, { ...inputs }, key)).toBe(true);
  });

  it('detailScoreIndex keeps its identity when the favourites state is replaced by an equal one', () => {
    const inputs = { ...base(), favouritesState: FAVOURITES_ONE };
    const next = { ...inputs, favouritesState: { status: 'ready', placeIds: new Set([1, 5]), areaIds: new Set() } };
    expect(keepsIdentity(inputs, next, 'detailScoreIndex')).toBe(true);
  });
});
