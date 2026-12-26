/**
 * The mocks and one-spot fixture of the `MapView` selection suites (MapViewSelectionOrdering, TideStripCalloutWiring,
 * ChipSelect, CalloutTravelDay, ResponsivePhone). Import it before `MapView`. Each suite mocks `MapLabels`,
 * `MapCallout` and `BottomSheet` itself, because they differ.
 */
import { fakeMap } from './mapViewLeafletMocks.jsx';
import React from 'react';
import { expect, vi } from 'vitest';
import { act, render } from '@testing-library/react';

const kit = vi.hoisted(() => ({ state: { isMobile: false, backgroundClick: null } }));

/**
 * The knobs: the phone flag, and the `click` handler a `useMapEvents` caller registered (only
 * `MapBackgroundClickController` uses that key). Members of the fake map go in `fakeMap.extras`.
 */
export const spotState = kit.state;

export { fakeMap };

// No test id on the map box: `MapView` draws its own `map-container`, which these suites query.
fakeMap.containerTestId = undefined;
fakeMap.events = (handlers) => {
  if (handlers?.click) kit.state.backgroundClick = handlers.click;
  return null;
};

vi.mock('../components/MapHeatLayer.jsx', () => ({ default: () => <div data-testid="map-heat-layer" /> }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => kit.state.isMobile }));

export const TODAY = '2026-01-15';

export const SPOT = {
  id: 1, name: 'Bamburgh-0', lat: 55.61, lng: -1.71, rid: 'North East', bortleClass: 4,
};

export function heatProp(overrides = {}) {
  return {
    enabled: true,
    hasHome: false,
    spots: [SPOT],
    areaSpots: [SPOT],
    pointsByKey: new Map([[`${TODAY}:SUNSET`, [{
      id: SPOT.id, name: SPOT.name, lat: SPOT.lat, lng: SPOT.lng, rid: SPOT.rid, r: [5],
    }]]]),
    windows: [{
      key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 5, conf: 1,
    }],
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[54.3, -3.4], [55.7, -1.3]],
    ...overrides,
  };
}

export function makeLocation() {
  return {
    id: SPOT.id,
    name: SPOT.name,
    lat: SPOT.lat,
    lon: SPOT.lng,
    regionName: SPOT.rid,
    bortleClass: SPOT.bortleClass,
    locationType: ['LANDSCAPE'],
    forecastsByDate: new Map([[TODAY, {
      sunset: { rating: 5, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    }]]),
  };
}

/** Mounts the suite's `MapView` on the spot; `props` replace the defaults. */
export async function renderSpotMap(MapView, props = {}) {
  let result;
  await act(async () => {
    result = render(
      <MapView locations={[makeLocation()]} date={TODAY} autoEventType={null} heat={heatProp()} {...props} />,
    );
  });
  return result;
}

/** The lazy `MapLabels` resolves behind `Suspense`; wait for its probe. */
export async function screenFindProbe(testId = 'probe-chip') {
  await act(async () => {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  });
  const node = document.querySelector(`[data-testid="${testId}"]`);
  expect(node).toBeTruthy();
  return node;
}
