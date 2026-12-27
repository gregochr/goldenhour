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
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { useEffect } from 'react';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import MapView from '../components/MapView.jsx';
import { windowKey } from '../utils/windowKeys.js';
import { tideIndexOf } from './tideFactsFixture.js';

const subscribers = new Set();
/** `[[south, west], [north, east]]`, Leaflet's own corner order. */
let viewBox = null;
const boundsOf = (box) => ({
  contains: ([lat, lng]) => lat >= box[0][0] && lat <= box[1][0] && lng >= box[0][1] && lng <= box[1][1],
  pad: () => boundsOf(box),
});
const movingMap = {
  eachLayer: () => {},
  getContainer: () => ({ clientHeight: 500 }),
  getZoom: () => 9,
  once: () => {},
  off: () => {},
  on: () => {},
  fire: () => {},
  flyTo: () => {},
  getBounds: () => boundsOf(viewBox),
  fitBounds: (box) => {
    viewBox = box;
    subscribers.forEach((h) => h.moveend?.({ target: movingMap }));
  },
};
/** Resubscribes when the handlers object changes, as react-leaflet's hook does. */
function useMovingMapEvents(handlers) {
  useEffect(() => {
    subscribers.add(handlers);
    return () => subscribers.delete(handlers);
  }, [handlers]);
  return movingMap;
}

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
  viewBox = AREA_BOX;
  subscribers.clear();
  mapViewState.liveMap = { map: movingMap, useMapEvents: useMovingMapEvents };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  mapViewState.liveMap = null;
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

/** The same pane, as an element a test can render again with a door. */
const pane = (props = {}) => (
  <MapView
    locations={[location(NEAR), location(FAR)]}
    date={TODAY}
    forecastDates={[TODAY]}
    autoEventType="SUNSET"
    heat={heat()}
    tideAlignmentIndex={alignment}
    {...props}
  />
);
const press = (node) => act(async () => { fireEvent.click(node); });

describe('the Tide button after a Plan door frames pins', () => {
  // The pin fit hands Leaflet a bounds object, which the mocked `leaflet` keeps as `{ points }`.
  const fitBox = movingMap.fitBounds;
  beforeEach(() => { movingMap.fitBounds = (bounds) => fitBox(bounds.points ?? bounds); });
  afterEach(() => { movingMap.fitBounds = fitBox; });

  it('appears as the door fit brings in a place the door before it had left out', async () => {
    let view;
    const door = (nonce, extra) => ({
      source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, nonce, ...extra,
    });
    await act(async () => { view = render(pane()); });
    // A door naming the inland place alone, then the whole catalogue, then a pan back inland: no coast anywhere.
    await act(async () => { view.rerender(pane({ planHandoff: door(1, { focusNames: [NEAR.name] }) })); });
    await press(screen.getByTestId('wf-filters-chip'));
    await press(screen.getByTestId('wf-filters-scope-all'));
    await act(async () => { movingMap.fitBounds(AREA_BOX); });
    expect(screen.queryByTestId('map-tide-button')).toBeNull();

    // The next door lifts that lens and fits its pins in one commit.
    const focusPoints = [[FAR.lat - 0.1, FAR.lng - 0.1], [FAR.lat + 0.1, FAR.lng + 0.1]];
    await act(async () => { view.rerender(pane({ planHandoff: door(2, { focusPoints }) })); });

    expect(screen.getByTestId('map-tide-button')).toBeInTheDocument();
  });
});

describe('the viewport tracker across renders', () => {
  it('keeps the one subscription it mounted with', async () => {
    await act(async () => { render(pane()); });
    const tracker = () => [...subscribers].filter((h) => h.moveend && h.zoomend);
    const mounted = tracker();
    expect(mounted).toHaveLength(1);

    // Coast into view, then out again: the handler's changed-answer counter moves both times.
    await press(screen.getByTestId('wf-filters-chip'));
    await press(screen.getByTestId('wf-filters-scope-all'));
    expect(screen.getByTestId('map-tide-button')).toBeInTheDocument();
    await act(async () => { movingMap.fitBounds(AREA_BOX); });
    expect(screen.queryByTestId('map-tide-button')).toBeNull();

    expect(tracker()[0]).toBe(mounted[0]);
  });
});

/** A second coastal place, up the coast from {@code FAR}. */
const FARTHER = { id: 3, name: 'Farther', lat: 52.5, lng: -4.0 };
const bothMiss = tideIndexOf([{
  date: TODAY,
  eventSummaries: [{
    targetType: 'SUNSET',
    regions: [{
      slots: [FAR, FARTHER].map((spot) => ({
        locationId: spot.id, locationName: spot.name, tideState: 'LOW', tideAligned: false,
      })),
    }],
  }],
}]);

describe('the Tide strip after a pan that leaves some of the coast in view', () => {
  it('counts only the places still in view', async () => {
    await act(async () => {
      render(pane({
        locations: [location(FAR), { ...location(FAR), ...FARTHER, lon: FARTHER.lng }],
        heat: { ...heat(), spots: [FAR, { ...FAR, ...FARTHER }] },
        tideAlignmentIndex: bothMiss,
      }));
    });
    await press(screen.getByTestId('wf-filters-chip'));
    await press(screen.getByTestId('wf-filters-scope-all'));
    await press(screen.getByTestId('map-tide-button'));
    expect(screen.getByTestId('wf-tide-strip-footer')).toHaveTextContent('2 coastal spots');

    await act(async () => { movingMap.fitBounds([[49.5, -6.0], [50.5, -5.0]]); });

    expect(screen.getByTestId('wf-tide-strip-footer')).toHaveTextContent('1 coastal spot');
  });
});
