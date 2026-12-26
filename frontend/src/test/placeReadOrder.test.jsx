/** A slow read of a list never lands over a newer one, and what counts as a write with no answer. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import useLocationsData from '../hooks/useLocationsData.js';
import { noAnswer } from '../utils/placeSentences.js';
import { deferred } from './locationHookKit.js';

vi.mock('../api/forecastApi.js', () => ({ fetchLocations: vi.fn() }));
vi.mock('../api/regionApi.js', () => ({ fetchRegions: vi.fn(() => Promise.resolve([])) }));
vi.mock('../api/areaApi.js', () => ({ fetchAreas: vi.fn(), fetchLocationAliases: vi.fn() }));

import { fetchLocations } from '../api/forecastApi.js';
import { fetchAreas, fetchLocationAliases } from '../api/areaApi.js';

beforeEach(() => {
  fetchLocations.mockResolvedValue([]);
  fetchAreas.mockResolvedValue([]);
  fetchLocationAliases.mockResolvedValue({ 9: ['Fell'] });
});

const LISTS = [
  {
    list: 'locations', fetch: fetchLocations, refresh: 'refreshLocations', read: (data) => data.locations,
    older: [{ id: 1 }], newer: [{ id: 2 }],
  },
  {
    list: 'areas', fetch: fetchAreas, refresh: 'refreshAreas', read: (data) => data.areas,
    older: [{ id: 1 }], newer: [{ id: 2 }],
  },
  {
    list: 'other names', fetch: fetchLocationAliases, refresh: 'refreshAliases', read: (data) => data.aliasesByLocation,
    older: { 9: ['Old'] }, newer: { 9: ['New'] },
  },
];

async function loaded() {
  const hook = renderHook(() => useLocationsData());
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook.result;
}

describe('reads that land out of order', () => {
  it.each(LISTS)('drops the older read of the $list', async ({ fetch, refresh, read, older, newer }) => {
    const result = await loaded();
    const slow = deferred();
    fetch.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(newer);
    let first;
    await act(async () => { first = result.current[refresh](); await result.current[refresh](); });
    await act(async () => { slow.resolve(older); await first; });
    expect(read(result.current)).toEqual(newer);
  });

  it.each(LISTS)('keeps the older read of the $list when the newer one fails', async ({ fetch, refresh, read, older }) => {
    const result = await loaded();
    const slow = deferred();
    fetch.mockReturnValueOnce(slow.promise).mockRejectedValueOnce(new Error('down'));
    let first;
    await act(async () => { first = result.current[refresh](); await result.current[refresh](); });
    await act(async () => { slow.resolve(older); await first; });
    expect(read(result.current)).toEqual(older);
  });

  it.each([
    {
      list: 'locations', fetch: fetchLocations, overtake: (result) => result.current.refreshLocations(),
      read: (data) => data.locations, expected: [], late: [{ id: 1 }],
    },
    {
      list: 'other names', fetch: fetchLocationAliases, overtake: (result) => result.current.refreshAliases(),
      read: (data) => data.aliasesByLocation, expected: { 9: ['Fell'] }, late: { 9: ['Old'] },
    },
  ])('drops the first read of the $list when a later one landed before it', async ({
    fetch, overtake, read, expected, late,
  }) => {
    const slow = deferred();
    fetch.mockReturnValueOnce(slow.promise);
    const hook = renderHook(() => useLocationsData());
    await act(async () => { await overtake(hook.result); });
    await act(async () => { slow.resolve(late); });
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    expect(read(hook.result.current)).toEqual(expected);
  });

  it('drops a read of the other names that was out when they were written', async () => {
    const result = await loaded();
    const slow = deferred();
    fetchLocationAliases.mockReturnValueOnce(slow.promise);
    let read;
    act(() => { read = result.current.refreshAliases(); });
    act(() => { result.current.setAliasesByLocation((map) => ({ ...map, 9: ['Saved'] })); });
    await act(async () => { slow.resolve({ 9: ['Fell'] }); await read; });
    expect(result.current.aliasesByLocation).toEqual({ 9: ['Saved'] });
  });
});

describe('noAnswer', () => {
  it.each([
    ['a timeout', { code: 'ECONNABORTED' }, true],
    ['a lost connection', { request: {} }, true],
    ['a bad gateway', { request: {}, response: { status: 502 } }, true],
    ['an unavailable gateway', { response: { status: 503 } }, true],
    ['a gateway timeout', { response: { status: 504 } }, true],
    ['a refusal that has its request', { request: {}, response: { status: 400 } }, false],
    ['a server fault', { response: { status: 500 } }, false],
    ['a fault in this page', new Error('x'), false],
  ])('%s', (_, error, expected) => {
    expect(noAnswer(error)).toBe(expected);
  });
});
