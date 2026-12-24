/**
 * The real Map over an away reach map built from the roster `useForecasts` hands the app: what the place card prints,
 * and which places a drive tier counts.
 *
 * <p>What breaks if these fail: the card stops naming the drive point; a place with no road route stays
 * counted within a drive tier, as though it were still being measured.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, renderHook, waitFor,
} from '@testing-library/react';
import './mapViewMocks.jsx';
import { mapViewState } from './mapViewMocks.jsx';
import { heatProp, region, TODAY } from './mapViewGlanceFixtures.js';
import { reachLensStub } from './reachLensStub.js';
import {
  AWAY_MATRIX, AWAY_REGION, SERVED_FORECASTS, SERVED_LOCATIONS,
} from './servedAwayRoster.js';
import { useForecasts } from '../hooks/useForecasts.js';
import { originReachMap, toOrigin } from '../utils/planOrigin.js';
import { buildReachVerdictIndex, buildRegionVerdictIndex } from '../utils/mapVerdict.js';

vi.mock('../api/forecastApi.js', () => ({
  fetchForecasts: vi.fn(() => Promise.resolve([])),
  fetchForecastsForDate: vi.fn(() => Promise.resolve([])),
  fetchLocations: vi.fn(() => Promise.resolve([])),
}));
beforeEach(() => {
  localStorage.clear();
  mapViewState.role = 'PRO_USER';
  mapViewState.isMobile = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
});
afterEach(() => {
  mapViewState.liveMap = null;
  document.body.replaceChildren();
  vi.useRealTimers();
  localStorage.clear();
});

/** The kit's still camera, with a container that has a parent: the card portals into that parent. */
function stubMap() {
  const container = document.body.appendChild(document.createElement('div'))
    .appendChild(document.createElement('div'));
  const noop = () => {};
  const map = {
    getContainer: () => container,
    getZoom: () => 9,
    getSize: () => ({ x: 390, y: 700 }),
    getBounds: () => ({ pad: () => ({ contains: () => true }), contains: () => true }),
    latLngToContainerPoint: () => ({ x: 100, y: 100 }),
    eachLayer: noop, addLayer: noop, on: noop, off: noop, once: noop, flyTo: noop, fitBounds: noop, panBy: noop,
  };
  return { map, useMapEvents: () => null };
}

async function servedRoster() {
  const { fetchForecasts, fetchLocations } = await import('../api/forecastApi.js');
  fetchForecasts.mockResolvedValue(SERVED_FORECASTS);
  fetchLocations.mockResolvedValue(SERVED_LOCATIONS);
  const hook = renderHook(() => useForecasts());
  await waitFor(() => expect(hook.result.current.locations).toHaveLength(SERVED_LOCATIONS.length));
  return hook.result.current.locations;
}

/** The away Map on tonight's sunset, its pill scoped to a 90-minute tier with the server's answer for the region. */
async function renderAway() {
  const locations = await servedRoster();
  const origin = toOrigin(AWAY_REGION);
  const driveOverrideById = originReachMap(origin, AWAY_MATRIX, {
    measuredAt: AWAY_REGION.drivesMeasuredAt, locations,
  });
  const spots = locations.map((l) => ({
    id: l.id, name: l.name, lat: l.lat, lng: l.lon, rid: l.regionName, regionName: l.regionName,
    bortleClass: l.bortleClass, skySubject: true,
  }));
  const states = new Map(spots.map((s) => [`#${s.id}`, 'rated']));
  const reachScope = {
    tierMinutes: 90,
    ...buildReachVerdictIndex([{
      date: TODAY, targetType: 'SUNSET', displayVerdict: 'MAYBE',
      regions: [{ regionName: AWAY_REGION.name, displayVerdict: 'MAYBE', meanRating: 3 }],
    }]),
  };
  const { default: MapView } = await import('../components/MapView.jsx');
  await act(async () => {
    render(
      <MapView
        locations={locations}
        date={TODAY}
        forecastDates={[TODAY]}
        autoEventType="SUNSET"
        regionVerdictIndex={buildRegionVerdictIndex([{
          date: TODAY,
          eventSummaries: [{ targetType: 'SUNSET', regions: [region(AWAY_REGION.name, 3, 4, 'MAYBE')] }],
        }])}
        origin={origin}
        heat={{
          ...heatProp(),
          spots,
          areaSpots: spots,
          driveOverrideById,
          windowStates: new Map([[`${TODAY}:SUNSET`, { states, unrated: [], stood: [] }]]),
        }}
        reachById={new Map()}
        reachLens={reachLensStub(90)}
        reachMeasured
        reachScope={reachScope}
      />,
    );
  });
}

const select = (name) => act(async () => { mapViewState.labelProps.onSelect(name); });

describe('the Map away, over the served roster', () => {
  it('prints the drive point on the place card', async () => {
    mapViewState.isMobile = true;
    mapViewState.liveMap = stubMap();
    await renderAway();

    await select('Bamburgh');

    expect(document.body).toHaveTextContent('55 min drive to Mardale Head');
  });

  it('counts the place still being measured within a drive tier, and not the one with no road route', async () => {
    await renderAway();

    expect(screen.getByTestId('wf-win-verdict-scope')).toHaveTextContent('within 1h30');
    // Bamburgh (55 min), Tynemouth (40) and Kelso (not measured yet); Wastwater has no road route.
    expect(screen.getByTestId('wf-win-verdict-count')).toHaveTextContent('3 rated');
  });
});
