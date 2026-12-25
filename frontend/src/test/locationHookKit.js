/**
 * The set-up shared by the location hook and drive-point suites. The vi.mock calls stay in each suite, so this file
 * imports no mocked module.
 */
import { act } from '@testing-library/react';
import { vi } from 'vitest';

/** The forecast API as the editor's hook sees it, every call a fresh mock. */
export function editorForecastApi() {
  return { updateLocation: vi.fn(), fetchValleyFloorCandidates: vi.fn(), fetchValleyFloorCell: vi.fn() };
}

/** The area API as the editor's hook sees it. */
export function editorAreaApi() {
  return { setLocationAliases: vi.fn() };
}

/** A promise settled by the test. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Starts a call without settling it. */
export function start(fn) {
  let pending;
  act(() => { pending = fn(); });
  return pending;
}

export const LOC = {
  id: 1,
  name: 'Bamburgh',
  lat: 55.6,
  lon: -1.7,
  locationType: ['LANDSCAPE'],
  solarEventType: ['SUNRISE', 'SUNSET'],
  tideType: [],
  region: { id: 2 },
};

export const SUB_REGIONS = [
  { id: 30, kind: 'SUB_REGION', name: 'Coast', locationIds: [1] },
  { id: 31, kind: 'SUB_REGION', name: 'Hills', locationIds: [9] },
];

/** The props of useLocationEditor, with everything loaded. */
export function editorProps(overrides = {}) {
  return {
    areas: SUB_REGIONS,
    subRegions: SUB_REGIONS,
    aliasesByLocation: { 1: ['Castle', 'Bamburgh Castle'] },
    setAliasesByLocation: vi.fn(),
    refreshLocations: vi.fn().mockResolvedValue(undefined),
    refreshAreas: vi.fn().mockResolvedValue(undefined),
    onLocationsChanged: vi.fn(),
    ...overrides,
  };
}
