/**
 * The mocks and fixtures shared by the phone-sheet `MapView` suites (MapViewMobilePeekSheet, MapViewMobileQuietStart,
 * MapViewMobileTideRule, MapViewRendersMemos). Unlike `mapViewMocks.jsx`, the map here hands every `useMapEvents`
 * handlers object back (`phoneState.handlers`) so a test can fire them, and reports the viewport in `phoneState.bounds`.
 *
 * <p>Import it FIRST, before `MapView`. Each suite mocks `MapLabels` and `BottomSheet` itself, because they differ.
 */
import React from 'react';
import { vi } from 'vitest';
import { act, render } from '@testing-library/react';

const kit = vi.hoisted(() => ({
  state: { isMobile: false, handlers: [], bounds: null, auroraStatus: null },
}));

/** The knobs: the phone flag, the collected map handlers, the viewport and the aurora status. */
export const phoneState = kit.state;

/** Puts the knobs back: the phone flag as given, no handlers, no bounds, no aurora status. */
export function resetPhoneState({ isMobile = false, bounds = null } = {}) {
  Object.assign(kit.state, { isMobile, bounds, handlers: [], auroraStatus: null });
}

vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });
  return { default: { icon, divIcon, point }, icon, divIcon, point };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));
vi.mock('react-leaflet', () => {
  // ⚠️ With no `bounds`, there is deliberately NO `getBounds`: `BoundsTracker`'s effect deps are `[map, onBounds]` and
  // `useMap()` returns a new object every call, so a `getBounds` answering with a fresh object would set state every
  // render and spin forever. A suite that sets `bounds` returns one stable object.
  const boundsReader = () => (kit.state.bounds ? { getBounds: () => kit.state.bounds } : {});
  return {
    MapContainer: ({ children }) => <div data-testid="map-container">{children}</div>,
    TileLayer: () => null,
    Popup: ({ children }) => <div>{children}</div>,
    Polyline: () => null,
    useMapEvents: (handlers) => {
      kit.state.handlers.push(handlers);
      return { getZoom: () => 9, ...boundsReader() };
    },
    useMap: () => ({
      eachLayer: () => {},
      getContainer: () => ({ clientHeight: 500, offsetWidth: 800, clientWidth: 800, parentElement: document.body }),
      getZoom: () => 9,
      ...boundsReader(),
      once: () => {},
      off: () => {},
      flyTo: () => {},
      fitBounds: () => {},
      panInside: () => {},
      getSize: () => ({ x: 390, y: 844 }),
      latLngToContainerPoint: () => ({ x: 195, y: 400 }),
    }),
  };
});
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'ADMIN' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => kit.state.isMobile }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: kit.state.auroraStatus }) }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
  getAstroAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn().mockResolvedValue([]) }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: () => null }));
// A thin observable stub, not `() => null`: a suite can see the card stand down. `location` is the prop that gates it.
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: ({ location }) => (location ? <div data-testid="mock-callout">{location.name}</div> : null),
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));
vi.mock('../components/MapHeatLayer.jsx', () => ({ default: () => <div /> }));

export const TODAY = '2026-01-15';
export const SPOT = {
  id: 1, name: 'Bamburgh', lat: 55.61, lng: -1.71, rid: 'North East', regionName: 'North East',
};

/** The one place, with a sunrise and a sunset today. `over` adds or replaces location fields. */
export function makeLocation({ sunriseRating = 4, ...over } = {}) {
  const sunrise = sunriseRating === 4
    ? { fierySkyPotential: 70, goldenHourPotential: 60 }
    : { fierySkyPotential: 20, goldenHourPotential: 15 };
  return {
    id: SPOT.id,
    name: SPOT.name,
    lat: SPOT.lat,
    lon: SPOT.lng,
    regionName: SPOT.rid,
    bortleClass: 4,
    locationType: ['LANDSCAPE'],
    ...over,
    forecastsByDate: new Map([[TODAY, {
      sunrise: { rating: sunriseRating, solarEventTime: `${TODAY}T08:24:00`, ...sunrise },
      sunset: { rating: 4, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    }]]),
  };
}

/** Today's two windows, so the pill's roster has more than one row and a step is meaningful. */
export function heatProp({ sunriseRating = 4, tide } = {}) {
  const extra = tide ? { tide } : {};
  return {
    enabled: true,
    hasHome: false,
    spots: [SPOT],
    areaSpots: [SPOT],
    pointsByKey: new Map(),
    windows: [
      { key: `${TODAY}:SUNRISE`, date: TODAY, targetType: 'SUNRISE', label: 'This morning', time: '08:24', bestRating: sunriseRating, conf: 1, ...extra },
      { key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 4, conf: 1, ...extra },
    ],
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[54.3, -3.4], [55.7, -1.3]],
  };
}

/** `renderMap` and `rerenderMap` (same mount, new props) over a suite's own element builder. */
export function mountsOf(mapElement) {
  return {
    async renderMap(props = {}) {
      let result;
      await act(async () => { result = render(mapElement(props)); });
      return result;
    },
    async rerenderMap(result, props = {}) {
      await act(async () => { result.rerender(mapElement(props)); });
    },
  };
}

/** Both tide suites' served days: a Poor sunrise and a Worth-it sunset, the coastal place aligned on each. */
const tideEvent = (targetType, meanRating, displayVerdict) => ({
  targetType,
  regions: [{
    regionName: SPOT.rid,
    meanRating,
    displayVerdict,
    slots: [{
      canopy: false, locationId: SPOT.id, locationName: SPOT.name, tideState: 'HIGH', tideAligned: true,
    }],
  }],
});
export const TIDE_DAYS = [{
  date: TODAY,
  eventSummaries: [tideEvent('SUNRISE', 1.2, 'STAND_DOWN'), tideEvent('SUNSET', 4.4, 'WORTH_IT')],
}];
/** The coastal-and-tidal place (`isCoastalTidalLocation`: a non-empty `tideType`) with a poor sunrise. */
export const tidalLocation = () => makeLocation({ sunriseRating: 1, tideType: ['HIGH'] });
/** Windows carrying the served tide line. */
export const tideHeatProp = () => heatProp({
  sunriseRating: 1, tide: { state: 'HIGH', direction: null, locationName: SPOT.name },
});

/** In-view and out-of-view viewports for the `bounds` knob. */
export const IN_VIEW_BOUNDS = { pad: () => ({ contains: () => true }) };
export const AWAY_BOUNDS = { pad: () => ({ contains: () => false }) };

/**
 * Fires `moveend` at the handlers carrying it (`BoundsTracker`'s), reporting `bounds`, and keeps them as the viewport:
 * the tracker's mount effect re-reads `getBounds()` on a later render and would otherwise report the old one again.
 */
export async function reportBounds(bounds) {
  kit.state.bounds = bounds;
  const handlers = kit.state.handlers.find((h) => typeof h.moveend === 'function');
  await act(async () => { handlers.moveend({ target: { getBounds: () => bounds } }); });
}
