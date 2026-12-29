/**
 * The Map's drive filter is the Plan's gate (`spotPassesReach`): under a finite tier it drops a place beyond it and an
 * UNROUTABLE one, and keeps a place whose drive is not measured yet. Find's "relaxed the drive-time filter" clause
 * reads the same answer.
 *
 * <p><b>What breaks if these fail:</b> a new or moved place (served PENDING) loses its label under a tier while the
 * heat field still paints it; or an away origin borrows the home drive; or Find says it relaxed a filter that was not
 * hiding the place.
 */
import {
  mountCorner, removeCorner, mapLabelsCalls, driveTabOf, heatProp, TODAY,
} from './mapViewDriveMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { fireEvent, renderHook, screen } from '@testing-library/react';

vi.mock('../components/map/MapLabels.jsx', async () => ({
  default: (await import('./mapViewDriveMocks.jsx')).SelectingLabels,
}));

import MapView from '../components/MapView.jsx';
import { useMapReach } from '../hooks/useMapReach.js';
import { findPickRelaxation } from '../utils/mapDoorPlans.js';
import { reachLensStub } from './reachLensStub.js';

const PENDING = 'Pending';
const MISSING = 'Missing';
const UNROUTABLE = 'Unroutable';
const OVER = 'Over';
const EXACT = 'Exact';

const LOCATIONS = [PENDING, MISSING, UNROUTABLE, OVER, EXACT].map((name, i) => ({
  id: i + 1,
  name,
  lat: 55.5 + i / 100,
  lon: -1.7,
  regionName: 'North East',
  locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, {
    sunset: { rating: 5, solarEventTime: `${TODAY}T16:12:00` },
  }]]),
}));
const SPOTS = LOCATIONS.map((l) => ({
  id: l.id, name: l.name, lat: l.lat, lng: l.lon, regionName: l.regionName, rid: l.regionName,
}));
const HOME = new Map([
  [1, { driveMinutes: null, driveStatus: 'PENDING' }],
  [3, { driveMinutes: null, driveStatus: 'UNROUTABLE' }],
  [4, { driveMinutes: 46, driveStatus: 'MEASURED' }],
  [5, { driveMinutes: 45, driveStatus: 'MEASURED' }],
]);
/** An away origin's map: the place home calls over-limit is PENDING here, and the home-pending one is over-limit. */
const AWAY = new Map([
  [1, { driveMinutes: 90, driveStatus: 'MEASURED' }],
  [3, { driveMinutes: null, driveStatus: 'UNROUTABLE' }],
  [4, { driveMinutes: null, driveStatus: 'PENDING' }],
  [5, { driveMinutes: 45, driveStatus: 'MEASURED' }],
]);

const renderTab = driveTabOf(MapView);
const drawnNames = () => mapLabelsCalls.at(-1).spots.map((s) => s.name).sort();
const heat = (override) => ({ ...heatProp(override, SPOTS), areaSpots: SPOTS });

beforeEach(() => {
  localStorage.clear();
  mapLabelsCalls.length = 0;
  mountCorner();
});

afterEach(() => {
  localStorage.clear();
  removeCorner();
  vi.clearAllMocks();
});

describe('the places the Map draws under a drive tier', () => {
  it('keeps pending, missing and exactly-at-the-limit places, and drops unroutable and over-limit ones', async () => {
    await renderTab({ locations: LOCATIONS, reachById: HOME, reachMeasured: true, heat: heat(undefined) });
    expect(drawnNames()).toHaveLength(5);

    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    fireEvent.click(screen.getByTestId('drive-time-filter-45'));

    expect(drawnNames()).toEqual([EXACT, MISSING, PENDING]);
  });

  it('reads only the away origin\'s map: what is pending or missing there is drawn whatever home says', async () => {
    await renderTab({
      locations: LOCATIONS, reachById: HOME, reachMeasured: true, heat: heat(AWAY),
    });
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    fireEvent.click(screen.getByTestId('drive-time-filter-45'));

    // Over is over the limit from home but PENDING from here; Missing has no override entry.
    expect(drawnNames()).toEqual([EXACT, MISSING, OVER]);
  });
});

describe('a Find pick under a drive tier', () => {
  const pick = (name, over = {}) => {
    const { result } = renderHook(() => useMapReach({
      heat: null,
      reachById: HOME,
      reachLens: reachLensStub(45),
      reachMeasured: true,
      driveLocked: false,
      selectedLocationName: null,
      ...over,
    }));
    return findPickRelaxation(LOCATIONS.find((l) => l.name === name), {
      rating: 5,
      minStars: 3,
      words: false,
      activeTypeFilters: new Set(),
      darkSkyFilter: false,
      passesDrive: result.current.passesDrive,
      heatArea: false,
      heat: null,
    });
  };

  it.each([PENDING, MISSING, EXACT])('relaxes nothing for %s, which the tier does not hide', (name) => {
    expect(pick(name).relaxed).toEqual([]);
  });

  it.each([UNROUTABLE, OVER])('says it relaxed the drive-time filter for %s', (name) => {
    expect(pick(name).relaxed).toEqual(['the drive-time filter']);
  });

  it('judges an away pick on the override alone', () => {
    const away = { heat: { driveOverrideById: AWAY } };
    expect(pick(OVER, away).driveRelaxed).toBe(false);
    expect(pick(MISSING, away).driveRelaxed).toBe(false);
    expect(pick(PENDING, away).driveRelaxed).toBe(true);
  });

  it('relaxes nothing when the tier is not applied', () => {
    expect(pick(OVER, { driveLocked: true }).relaxed).toEqual([]);
  });
});
