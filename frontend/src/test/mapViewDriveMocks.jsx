/**
 * The harness of the drive-time `MapView` suites (MapViewDriveLocked, MapViewDriveOverride, MapViewReachTier): the
 * mocks, a corner container the `⌂` control can land in, and the two-place roster the first two share.
 * Import it FIRST, before `MapView`. Each suite mocks `MapLabels` itself: the first two with {@link SelectingLabels}.
 */
import React from 'react';
import { vi } from 'vitest';
import { act, render } from '@testing-library/react';

const kit = vi.hoisted(() => ({
  /** The reader's role; set it at the top of a suite. */
  drive: { role: 'PRO_USER' },
  corner: { el: null },
  heatLayerCalls: [],
}));

export const drive = kit.drive;
/** Every props object `MapView` has handed `MapHeatLayer`; empty it in `beforeEach`. */
export const mapHeatLayerCalls = kit.heatLayerCalls;

/** Attaches the corner container the `⌂` control portals into; pair with {@link removeCorner}. */
export function mountCorner() {
  kit.corner.el = document.createElement('div');
  kit.corner.el.className = 'leaflet-bottom leaflet-right';
  document.body.appendChild(kit.corner.el);
}
export const removeCorner = () => kit.corner.el.remove();

// A minimal working `L.Control`, `L.DomEvent` and a document-attached corner container — the same
// miniature `MapViewCentreOnHome.test.jsx` uses — so `CentreOnHomeControl`'s `⌂` portal actually
// lands somewhere `screen` can find it (D1's "the ⌂ control still present while away" case needs a
// real query, not a detached node).
vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });

  class Control {
    constructor(options = {}) { this.options = options; }

    addTo(map) {
      this._container = this.onAdd(map);
      this._container.classList.add('leaflet-control');
      map._corner.appendChild(this._container);
      return this;
    }

    remove() {
      this._container?.remove();
      return this;
    }
  }

  const DomEvent = {
    disableClickPropagation: () => {},
    disableScrollPropagation: () => {},
  };
  const L = { icon, divIcon, point, Control, DomEvent };
  return { default: L, ...L };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map-container">{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMapEvents: () => null,
  useMap: () => ({
    eachLayer: () => {},
    getContainer: () => ({ clientHeight: 500 }),
    getZoom: () => 9,
    once: () => {},
    off: () => {},
    flyTo: () => {},
    fitBounds: () => {},
    addControl: () => {},
    _corner: kit.corner.el,
  }),
}));

/** Every props object the label probe has been handed; empty it in `beforeEach`. */
export const mapLabelsCalls = [];
/** How many places the label layer was last handed: the places the map draws. */
export const drawnSpotCount = () => mapLabelsCalls.at(-1)?.spots?.length;
/**
 * The label probe of the two roster suites: a button that selects each place. Hand it to `vi.mock` for `MapLabels`
 * with `(await import('./mapViewDriveMocks.jsx')).SelectingLabels`.
 */
export function SelectingLabels(props) {
  mapLabelsCalls.push(props);
  return (
    <div>
      {['Near', 'Far-home-only'].map((name) => (
        <button key={name} type="button" data-testid={`probe-chip-${name}`} onClick={() => props.onSelect(name)}>
          {name}
        </button>
      ))}
    </div>
  );
}

vi.mock('../components/MapHeatLayer.jsx', () => ({
  default: (props) => { kit.heatLayerCalls.push(props); return <div data-testid="map-heat-layer" />; },
}));
// The callout is a probe of what `MapView` passes it from `driveMinutesFor` and `driveToFor`.
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => (
    <div data-testid="probe-callout">
      <span data-testid="probe-callout-name">{props.location?.name ?? ''}</span>
      <span data-testid="probe-callout-drive-minutes">{JSON.stringify(props.driveMinutes)}</span>
      <span data-testid="probe-callout-drive-to">{JSON.stringify(props.driveTo)}</span>
    </div>
  ),
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: kit.drive.role }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
  getAstroAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn().mockResolvedValue([]) }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: () => null }));

export const TODAY = '2026-01-15';

export const NEAR_ID = 1;
export const FAR_HOME_ONLY_ID = 2;

export function makeLocations() {
  return [
    {
      id: NEAR_ID,
      name: 'Near',
      lat: 55.61,
      lon: -1.71,
      regionName: 'North East',
      locationType: ['LANDSCAPE'],
      forecastsByDate: new Map([[TODAY, {
        sunset: { rating: 5, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
      }]]),
    },
    {
      // Present ONLY in the home `userDriveTimes` fetch, absent from the away override map —
      // proves the override never falls back to it (test b).
      id: FAR_HOME_ONLY_ID,
      name: 'Far-home-only',
      lat: 55.7,
      lon: -1.8,
      regionName: 'North East',
      locationType: ['LANDSCAPE'],
      forecastsByDate: new Map([[TODAY, {
        sunset: { rating: 5, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
      }]]),
    },
  ];
}

export function heatProp(driveOverrideById, spots = []) {
  return {
    enabled: true,
    hasHome: false,
    spots,
    areaSpots: [],
    pointsByKey: new Map([[`${TODAY}:SUNSET`, []]]),
    windows: [{
      key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 5, conf: 1,
    }],
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[54.3, -3.4], [55.7, -1.3]],
    ...(driveOverrideById !== undefined ? { driveOverrideById } : {}),
  };
}

/** `renderTab` for the two suites on the two-place roster, over the suite's own `MapView` import. */
export const driveTabOf = (MapView) => async (props = {}) => {
  let result;
  await act(async () => {
    result = render(
      <MapView
        locations={makeLocations()}
        date={TODAY}
        autoEventType="SUNSET"
        forecastDates={[TODAY]}
        {...props}
      />,
    );
  });
  return result;
};
