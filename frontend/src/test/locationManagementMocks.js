import { vi } from 'vitest';

/*
 * The module mocks every test that mounts LocationManagementView needs. `vi.mock` calls are hoisted and stay in each
 * test file; they take these factories through a dynamic import so the shape lives in one place:
 *
 *   vi.mock('../api/forecastApi', async () => (await import('./locationManagementMocks.js')).forecastApiMock());
 */

/** The forecast API's location calls the view's hooks use. */
export const forecastApiMock = () => ({
  fetchLocations: vi.fn(),
  addLocation: vi.fn(),
  updateLocation: vi.fn(),
  setLocationEnabled: vi.fn(),
  geocodePlace: vi.fn(),
  enrichLocation: vi.fn(),
  resetLocationFailures: vi.fn(),
  fetchValleyFloorCandidates: vi.fn(),
  fetchValleyFloorCell: vi.fn(),
});

/** The region API. */
export const regionApiMock = () => ({ fetchRegions: vi.fn() });

/** The area API, aliases included. */
export const areaApiMock = () => ({
  fetchAreas: vi.fn(),
  fetchUncoveredLocations: vi.fn(),
  createArea: vi.fn(),
  updateArea: vi.fn(),
  setAreaLocations: vi.fn(),
  deleteArea: vi.fn(),
  fetchLocationAliases: vi.fn(),
  setLocationAliases: vi.fn(),
});

/** The tide API. */
export const tideApiMock = () => ({ fetchTideStats: vi.fn(), fetchAllTideStats: vi.fn() });

/** The admin drive-time API: no unroutable locations. */
export const driveTimesAdminApiMock = () => ({ fetchUnroutableLocations: vi.fn(() => Promise.resolve([])) });

/** The access-note API (the location panel's Getting there section): no note. */
export const locationNotesApiMock = () => ({
  fetchLocationNote: vi.fn(() => Promise.resolve(null)),
  saveLocationNote: vi.fn(),
  removeLocationNote: vi.fn(),
});

/** The season list the location forms read. It answers with no seasons, and survives `clearAllMocks`. */
export const seasonsApiMock = () => ({
  fetchSeasons: vi.fn().mockResolvedValue([]),
  fetchAdminSeasons: vi.fn().mockResolvedValue([]),
  addSeason: vi.fn(),
  updateSeason: vi.fn(),
  deleteSeason: vi.fn(),
});
