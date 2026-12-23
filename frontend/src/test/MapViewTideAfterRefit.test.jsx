/**
 * The Tide button after a scope switch that refits the map. `HeatBoundsController` fires `moveend` synchronously from
 * its own passive effect, and `MapView` hands the tide pools to the bounds handler in a LAYOUT effect so the report is
 * judged against the places of this commit. With a passive effect, or a tracker that resubscribes and misses the
 * event, the new viewport is judged against the screen before: the coast comes into view and no Tide button appears
 * until the reader pans.
 *
 * <p>The fake Leaflet map here moves: `fitBounds` sets the viewport and fires `moveend` before it returns, and its
 * `useMapEvents` resubscribes when the handlers object changes, as react-leaflet's does.
 */
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';

const leafletMap = vi.hoisted(() => {
  const handlers = new Set();
  /** `[[south, west], [north, east]]`, Leaflet's own corner order; null until the first fit. */
  let view = null;
  const boundsOf = (box) => ({
    contains: ([lat, lng]) => lat >= box[0][0] && lat <= box[1][0] && lng >= box[0][1] && lng <= box[1][1],
    pad: () => boundsOf(box),
  });
  const map = {
    eachLayer: () => {},
    getContainer: () => ({ clientHeight: 500 }),
    getZoom: () => 9,
    once: () => {},
    off: () => {},
    on: () => {},
    fire: () => {},
    flyTo: () => {},
    getBounds: () => boundsOf(view),
    fitBounds: (box) => {
      view = box;
      handlers.forEach((h) => h.moveend?.({ target: map }));
    },
  };
  return { map, handlers, reset: (box) => { view = box; handlers.clear(); } };
});

vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });
  return { default: { icon, divIcon, point }, icon, divIcon, point };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));
vi.mock('react-leaflet', async () => {
  const { useEffect } = await import('react');
  return {
    MapContainer: ({ children }) => <div>{children}</div>,
    TileLayer: () => null,
    Popup: ({ children }) => <div>{children}</div>,
    Polyline: () => null,
    useMap: () => leafletMap.map,
    useMapEvents: (events) => {
      useEffect(() => {
        leafletMap.handlers.add(events);
        return () => leafletMap.handlers.delete(events);
      }, [events]);
      return leafletMap.map;
    },
  };
});

vi.mock('../components/MapHeatLayer.jsx', () => ({ default: () => <div /> }));
vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => <div /> }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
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
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: () => null }));

import MapView from '../components/MapView.jsx';
import { windowKey } from '../utils/windowKeys.js';
import { tideIndexOf } from './tideFactsFixture.js';

const TODAY = '2026-01-15';
const KEY = windowKey(TODAY, 'SUNSET');

/** An inland place in the reader's area box, and a coastal one outside it. */
const NEAR = {
  id: 1, name: 'Near', lat: 55.6, lng: -1.7, rid: 'North East',
};
const FAR = {
  id: 2, name: 'Far', lat: 50.1, lng: -5.5, rid: 'Cornwall',
};
const AREA_BOX = [[55.0, -2.5], [56.0, -1.0]];
const EVERYWHERE_BOX = [[49.0, -7.0], [57.0, 0.0]];

const TIDE = {
  locationName: 'Far',
  state: 'LOW',
  direction: 'RISING',
  range: '4.3 m',
  rangeAnomaly: 'about average',
  curve: [0, 0.3, 0.7, 1, 0.6, 0.2, 0],
  windowPosition: 0.32,
  windowLevel: 0.2,
  sunrisePosition: 0.32,
  sunsetPosition: 0.7,
  extremes: [{ kind: 'LW', position: 0.3, time: '07:30' }],
  heightAtWindow: '0.9 m',
};

/** Both want high water and the water at the light is low, so the strip's footer counts each as a miss. */
const alignment = tideIndexOf([{
  date: TODAY,
  eventSummaries: [{
    targetType: 'SUNSET',
    regions: [{
      slots: [NEAR, FAR].map((spot) => ({
        locationId: spot.id, locationName: spot.name, tideState: 'LOW', tideAligned: false,
      })),
    }],
  }],
}]);

const location = (spot) => ({
  id: spot.id,
  name: spot.name,
  lat: spot.lat,
  lon: spot.lng,
  regionName: spot.rid,
  locationType: ['LANDSCAPE'],
  tideType: spot === FAR ? ['HIGH'] : [],
  forecastsByDate: new Map([[TODAY, { sunset: { rating: 4, solarEventTime: `${TODAY}T16:12:00` } }]]),
});

const heat = () => ({
  enabled: true,
  hasHome: true,
  spots: [NEAR, FAR],
  areaSpots: [NEAR],
  pointsByKey: new Map([[KEY, [{
    id: NEAR.id, name: NEAR.name, lat: NEAR.lat, lng: NEAR.lng, rid: NEAR.rid, r: [4],
  }]]]),
  windows: [{
    key: KEY, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 4, conf: 1, tide: TIDE,
  }],
  areaBounds: AREA_BOX,
  catalogueBounds: EVERYWHERE_BOX,
});

beforeEach(() => {
  localStorage.clear();
  leafletMap.reset(AREA_BOX);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('the Tide button after a scope switch that refits the map', () => {
  it('appears as the coast comes into view', async () => {
    await act(async () => {
      render(
        <MapView
          locations={[location(NEAR), location(FAR)]}
          date={TODAY}
          forecastDates={[TODAY]}
          autoEventType="SUNSET"
          heat={heat()}
          tideAlignmentIndex={alignment}
        />,
      );
    });
    expect(screen.queryByTestId('map-tide-button')).toBeNull();

    await act(async () => { fireEvent.click(screen.getByTestId('wf-filters-chip')); });
    await act(async () => { fireEvent.click(screen.getByTestId('wf-filters-scope-all')); });

    expect(screen.getByTestId('map-tide-button')).toBeInTheDocument();
  });
});
