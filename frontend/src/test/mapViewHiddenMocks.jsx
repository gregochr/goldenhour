/**
 * The harness of the hidden-pane camera suites (MapViewCameraHeldWhileHidden, MapViewHiddenMount): everything but the
 * fake map, which each suite builds itself (they measure differently) and hands over as `pane.map`.
 * Import it FIRST, before `MapView`.
 */
import './mapViewCornerMocks.js';
import './mapViewQuietMocks.jsx';
import React from 'react';
import { vi } from 'vitest';
import { act, render } from '@testing-library/react';
import MapView from '../components/MapView.jsx';

const kit = vi.hoisted(() => ({ pane: { map: null, phone: false } }));

/** The knobs: the suite's fake map and the phone flag. */
export const pane = kit.pane;
/** Camera calls in the order they happened: 'invalidateSize', 'fitBounds', 'flyTo'. */
export const cameraLog = [];
/** The recorded args of each fit, aligned to the 'fitBounds' entries of `cameraLog`. */
export const fitArgs = [];
/** The camera methods of a fake map, recording into {@link cameraLog}. */
export const recordingCamera = {
  invalidateSize: () => { cameraLog.push('invalidateSize'); },
  flyTo: () => { cameraLog.push('flyTo'); },
  fitBounds: (bounds, options) => { cameraLog.push('fitBounds'); fitArgs.push([bounds, options]); },
};

vi.mock('react-leaflet', async () => {
  const { corner: container } = await import('./mapViewCornerMocks.js');
  return {
    MapContainer: ({ children }) => <div data-testid="map-container">{children}</div>,
    TileLayer: () => null,
    Popup: ({ children }) => <div>{children}</div>,
    Polyline: () => null,
    useMapEvents: () => null,
    useMap: () => {
      kit.pane.map._corner = container.el;
      return kit.pane.map;
    },
  };
});
vi.mock('../components/MapHeatLayer.jsx', () => ({
  default: () => <div data-testid="map-heat-layer" />,
}));
vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => null }));
vi.mock('../components/map/MapCallout.jsx', () => ({ default: () => null }));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));
vi.mock('../components/map/FiltersPopover.jsx', () => ({
  default: () => null,
  DRIVE_TIME_TIERS: [[0, 'Any'], [45, '45 min'], [90, '1h 30'], [150, '2h 30']],
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => kit.pane.phone }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

export const TODAY = '2026-01-15';

const slot = (rating) => ({
  rating, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60,
});
export const NEAR = {
  id: 1, name: 'Near', lat: 55.61, lon: -1.71, regionName: 'North East', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, { sunset: slot(5) }]]),
};
export const FAR = {
  id: 3, name: 'Far', lat: 54.45, lon: -3.0, regionName: 'Lake District', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, { sunset: slot(5) }]]),
};
export const LOCATIONS = [NEAR, FAR];

const spotOf = (loc) => ({
  id: loc.id, name: loc.name, lat: loc.lat, lng: loc.lon, regionName: loc.regionName,
  rid: loc.regionName, bortleClass: 4, r: [5],
});

export const HEAT = {
  enabled: true,
  hasHome: false,
  spots: LOCATIONS.map(spotOf),
  areaSpots: [spotOf(NEAR)],
  pointsByKey: new Map([[`${TODAY}:SUNSET`, []]]),
  windows: [
    {
      key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 5, conf: 1,
    },
  ],
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[53.9, -3.4], [55.7, -1.3]],
};

function tree(props) {
  return (
    <MapView
      locations={LOCATIONS}
      date={TODAY}
      autoEventType="SUNSET"
      forecastDates={[TODAY]}
      heat={HEAT}
      {...props}
    />
  );
}

export async function renderTab(props) {
  let result;
  await act(async () => { result = render(tree(props)); });
  return result;
}

export async function update(rerender, props) {
  await act(async () => { rerender(tree(props)); });
}

export const fits = () => cameraLog.filter((c) => c === 'fitBounds').length;
