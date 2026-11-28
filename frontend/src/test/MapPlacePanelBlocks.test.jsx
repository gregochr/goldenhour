/**
 * The docked place panel's blocks that live in its scrolling body (docs/engineering/map-place-panel-plan.md section 6 #13):
 * the Met Office warning chips, the High-water row, and the "How was it?" rating block on a past window.
 *
 * <p>The content is `MapPlaceBody`'s and the phone card renders the same one (`MapCalloutWarnings.test.jsx`,
 * `MapCalloutHighWater.test.jsx`, `MapCalloutRating.test.jsx` pin it there); this file pins that the PANEL mounts each
 * where the design says, keeps the state the parent now lends it (`usePlaceBodyState`) across renders, and resets that
 * state on a new place or window.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));
vi.mock('../api/outcomeRatingApi.js', () => ({
  fetchMyRatings: vi.fn(),
  putRating: vi.fn(),
  fetchAllRatingsForSlot: vi.fn(),
}));

import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import { getWarnings } from '../api/warningsApi.js';
import { WarningsProvider } from '../context/WarningsContext.jsx';
import { rowKey } from '../hooks/useOutcomeRatings.js';
import { ATTRIBUTION, response, warning } from './warningsFixture.js';

function makeMap() {
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  Object.defineProperty(container, 'offsetWidth', { value: 1000, configurable: true });
  return {
    zoom: 9,
    getZoom() { return this.zoom; },
    getSize: () => ({ x: 1000, y: 600 }),
    getContainer: () => container,
    latLngToContainerPoint: () => ({ x: 300, y: 300 }),
    panBy() {},
    flyTo() {},
    on() {},
    off() {},
  };
}

/** 10:00 UTC on the 15th: yesterday's sunset is long over, today's is still to come. */
const NOW = new Date('2026-06-15T10:00:00Z');
const TODAY = '2026-06-15';
const YESTERDAY = '2026-06-14';

const YELLOW = warning({ warningId: 'y', weatherTypes: ['WIND'], validFrom: '2026-06-15T00:00:00Z', validTo: '2026-06-17T00:00:00Z' });

const LOCATION = {
  id: 7,
  name: 'Bamburgh',
  lat: 55.6,
  lon: -1.7,
  regionName: 'North East',
  bortleClass: 3,
  tideType: ['HIGH'],
  locationType: ['SEASCAPE'],
  forecastsByDate: new Map([
    [TODAY, { sunset: { solarEventTime: `${TODAY}T20:10:00`, warningIds: ['y'] } }],
    [YESTERDAY, { sunset: { solarEventTime: `${YESTERDAY}T20:10:00` } }],
  ]),
};
const OTHER = { ...LOCATION, id: 8, name: 'Dunstanburgh' };

const LIVE = {
  id: `solar:${TODAY}:SUNSET`, kind: 'solar', eventType: 'SUNSET', date: TODAY, past: false, served: true,
  label: 'Tonight sunset', dayLabel: 'Tonight', time: '21:10', badges: [],
};
const PAST = {
  id: `solar:${YESTERDAY}:SUNSET`, kind: 'solar', eventType: 'SUNSET', date: YESTERDAY, past: true, served: false,
  label: 'Yesterday sunset', dayLabel: 'Yesterday', time: '21:10', badges: [],
};
const HW = {
  id: `hw:${TODAY}:HIGH_WATER`, kind: 'hw', eventType: 'HIGH_WATER', date: TODAY, label: 'Tonight high water',
  dayLabel: 'Tonight', time: '12:40', served: false, scored: false, bestRating: null, badges: [],
};
const KEY = rowKey(LOCATION.id, YESTERDAY, 'SUNSET');

function ratingsFor({ mine = [] } = {}) {
  return {
    loaded: true,
    covers: () => true,
    canRate: true,
    mine: new Map(mine),
    saving: new Set(),
    saveError: new Set(),
    tagSaving: new Set(),
    tagSaveError: new Set(),
    rate: vi.fn().mockResolvedValue(true),
    rateTag: vi.fn().mockResolvedValue(true),
    clearSaveError: vi.fn(),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  currentMap = makeMap();
  getWarnings.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  currentMap = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

function panel(props = {}) {
  return (
    <MapPlacePanel
      location={LOCATION}
      event={LIVE}
      rating={4}
      ratingKnown
      scoresKnown
      {...props}
    />
  );
}

async function mount(props = {}, served = response([])) {
  getWarnings.mockResolvedValue(served);
  let result;
  await act(async () => {
    result = render(<WarningsProvider>{panel(props)}</WarningsProvider>);
  });
  return result;
}

describe('the panel\'s Met Office warning chips', () => {
  it('draws them in the scrolling body, under the verdict line and apart from the rating badge', async () => {
    await mount({}, response([YELLOW]));
    const strip = screen.getByTestId('map-callout-warnings');
    expect(screen.getByTestId('map-callout-scroll')).toContainElement(strip);
    const verdict = screen.getByTestId('map-callout-verdict');
    expect(verdict).not.toContainElement(strip);
    // After the verdict line in document order.
    expect(verdict.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('warning-chip')).toHaveTextContent('Yellow warning of wind');
    expect(screen.getByTestId('warning-attribution')).toHaveTextContent(ATTRIBUTION);
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('4★ Worth it');
  });

  it('draws none on a window already gone', async () => {
    await mount({ event: PAST }, response([YELLOW]));
    expect(screen.queryByTestId('map-callout-warnings')).toBeNull();
  });
});

describe('the panel on the High-water row', () => {
  it('says "Big seas" beside "high water tonight", prints the lead, and has no reason button or rating block', async () => {
    await mount({
      event: HW, rating: null, evRows: [LIVE, HW], highWaterLead: 'Big seas at the pier.', userRole: 'PRO_USER', ratings: ratingsFor(),
    });
    expect(screen.getByTestId('map-callout-hw-word')).toHaveTextContent('Big seas');
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('high water tonight');
    expect(screen.getByTestId('map-callout-hw-lead')).toHaveTextContent('Big seas at the pier.');
    expect(screen.queryByTestId('map-callout-reason')).toBeNull();
    expect(screen.queryByTestId('map-callout-score')).toBeNull();
    expect(screen.queryByTestId('outcome-rating-block')).toBeNull();
    // The strip leaves the High-water row out, as the card's does.
    fireEvent.click(screen.getByTestId('map-callout-strip-toggle'));
    expect(screen.getAllByTestId('map-callout-strip-cell').map((c) => c.getAttribute('data-ev-id'))).toEqual([LIVE.id]);
  });
});

describe('the panel\'s "How was it?" block on a past window', () => {
  const past = (props = {}) => ({
    event: PAST, userRole: 'PRO_USER', ratings: ratingsFor(), ...props,
  });

  it('mounts inside the scrolling body, after the facts and before the actions', async () => {
    await mount(past({ driveMinutes: 30 }));
    const block = screen.getByTestId('outcome-rating-block');
    const scroll = screen.getByTestId('map-callout-scroll');
    expect(scroll).toContainElement(block);
    expect(within(screen.getByTestId('map-callout-actions')).queryByTestId('outcome-rating-block')).toBeNull();
    expect(block).toHaveAttribute('data-state', 'unrated');
    // A past window hides Show in This week; Zoom to it stays.
    expect(screen.queryByTestId('map-callout-open-in-plan')).toBeNull();
    expect(screen.getByTestId('map-callout-zoom')).toBeInTheDocument();
  });

  it('rates through the reader\'s ratings with this place and window', async () => {
    const ratings = ratingsFor();
    await mount(past({ ratings }));
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('outcome-rating-star')[3]);
    });
    expect(ratings.rate).toHaveBeenCalledWith(7, YESTERDAY, 'SUNSET', 4);
  });

  it('shows the reader\'s own rating when one is held, and the verdict line still reads "sunset yesterday"', async () => {
    await mount(past({ ratings: ratingsFor({ mine: [[KEY, { rating: 4, updatedAt: 'x' }]] }) }));
    expect(screen.getByTestId('outcome-rating-block')).toHaveAttribute('data-state', 'rated');
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('sunset yesterday');
  });

  it('a Lite reader sees it locked', async () => {
    await mount(past({ userRole: 'LITE_USER' }));
    expect(screen.getByTestId('outcome-rating-block')).toHaveAttribute('data-state', 'lite');
  });

  it('does not mount without the reader\'s ratings, for a hide, or on a live window', async () => {
    const { rerender } = await mount(past({ ratings: null }));
    expect(screen.queryByTestId('outcome-rating-block')).toBeNull();
    await act(async () => {
      rerender(<WarningsProvider>{panel(past({ location: { ...LOCATION, locationType: ['WILDLIFE'] } }))}</WarningsProvider>);
    });
    expect(screen.queryByTestId('outcome-rating-block')).toBeNull();
    await act(async () => { rerender(<WarningsProvider>{panel({ userRole: 'PRO_USER', ratings: ratingsFor() })}</WarningsProvider>); });
    expect(screen.queryByTestId('outcome-rating-block')).toBeNull();
  });

  it('puts "Change" back to the done row when the place changes (the block\'s own state resets with the selection)', async () => {
    const ratings = ratingsFor({ mine: [[KEY, { rating: 4, updatedAt: 'x' }]] });
    const { rerender } = await mount(past({ ratings }));
    await act(async () => { fireEvent.click(screen.getByTestId('outcome-rating-change')); });
    expect(screen.getByTestId('outcome-rating-block')).toHaveAttribute('data-state', 'changing');
    await act(async () => {
      rerender(<WarningsProvider>{panel(past({ ratings, location: OTHER }))}</WarningsProvider>);
    });
    // A different place, which this reader has not rated: the grid, not the half-changed block.
    expect(screen.getByTestId('outcome-rating-block')).toHaveAttribute('data-state', 'unrated');
  });
});
