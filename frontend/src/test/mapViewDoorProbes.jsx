/**
 * The mocks and roster of `MapViewMapScreen` and `MapViewPlanHandoff`: a desktop Pro reader, the heat, label and callout
 * probes, and the one 5-star place both suites start from. Import it before `MapView`.
 */
import React from 'react';
import { vi } from 'vitest';

const kit = vi.hoisted(() => ({ heatLayerCalls: [], mapLabelsCalls: [] }));

/** The field, recording the points it is handed - the lens is asserted on what the kernel gets. Empty per test. */
export const heatLayerCalls = kit.heatLayerCalls;
/** Every props object handed to `MapLabels` - the filtered/visible pool. Empty per test. */
export const mapLabelsCalls = kit.mapLabelsCalls;

vi.mock('../components/MapHeatLayer.jsx', () => ({
  default: (props) => { kit.heatLayerCalls.push(props); return <div data-testid="map-heat-layer" />; },
}));
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => { kit.mapLabelsCalls.push(props); return null; },
}));
// The selection callout as a probe: a location the carried floor filters OUT of the visible pool still gets its
// callout, because the effect is a direct state write.
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => (
    <div data-testid="probe-callout">
      <span data-testid="probe-callout-name">{props.location?.name ?? ''}</span>
    </div>
  ),
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

export const TODAY = '2026-01-15';

/** Rated 5 stars for both of today's windows, in "North East". */
export const NEAR = {
  id: 1, name: 'Near', lat: 55.61, lon: -1.71, regionName: 'North East', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, {
    sunset: { rating: 5, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    sunrise: { rating: 5, solarEventTime: `${TODAY}T08:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
  }]]),
};

export function spotOf(loc, rating = 5) {
  return {
    id: loc.id, name: loc.name, lat: loc.lat, lng: loc.lon, regionName: loc.regionName,
    rid: loc.regionName, bortleClass: 4, r: [rating],
  };
}
