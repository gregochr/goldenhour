/**
 * The place panel's sky block (docs/engineering/sky-symbols-plan.md, SK2): `[symbol] Clear at sunrise`, then time,
 * temperature and wind, then four thin bars (LOW, MID, HIGH %, RAIN mm, full at 5 mm), all read off the served slot
 * entry. What breaks if these fail: a symbol with no word, a bar drawn at 0 for a figure the slot never carried, a block
 * on a night window, or a hide's comfort block printing its temperature and wind twice.
 *
 * <p>The phone's `MapCallout` renders the same `MapPlaceBody`, so one block serves both.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render, screen, within } from '@testing-library/react';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));

import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import MapSkyBlock from '../components/map/MapSkyBlock.jsx';
import { getWarnings } from '../api/warningsApi.js';
import { WarningsProvider } from '../context/WarningsContext.jsx';
import { buildSlotIndex } from '../utils/locationSheet.js';
import { response } from './warningsFixture.js';
import { makeMap } from './placePanelKit.jsx';

const NOW = new Date('2026-06-15T10:00:00Z');
const TODAY = '2026-06-15';

const LOCATION = {
  id: 7, name: 'Blackhall Rocks', lat: 54.7, lon: -1.3, regionName: 'North East', bortleClass: 3,
  tideType: [], locationType: ['SEASCAPE'], forecastsByDate: new Map(),
};
const HIDE = { ...LOCATION, locationType: ['WILDLIFE'] };
const SUNRISE = {
  id: `solar:${TODAY}:SUNRISE`, kind: 'solar', eventType: 'SUNRISE', date: TODAY, past: false, served: true,
  label: 'Tonight sunrise', dayLabel: 'Tonight', time: '05:10', badges: [],
};
const NIGHT = {
  id: `astro:${TODAY}`, kind: 'astro', eventType: 'ASTRO', date: TODAY, past: false, served: true,
  label: 'Tonight astro', dayLabel: 'Tonight', time: '23:00', badges: [],
};

const slotIndexOf = (slot) => buildSlotIndex([{
  date: TODAY,
  eventSummaries: [{
    targetType: 'SUNRISE',
    regions: [{ regionName: 'North East', slots: [{
      locationId: 7, locationName: 'Blackhall Rocks', solarEventTime: `${TODAY}T04:10:00`, ...slot,
    }] }],
  }],
}]);

const CLEAR_SLOT = {
  sky: 'CLEAR', lowCloudPercent: 4, midCloudPercent: 0, highCloudPercent: 8, precipitationMm: 0,
  temperatureCelsius: 2.4, windSpeedMs: 3.1,
};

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

async function mount(props = {}) {
  getWarnings.mockResolvedValue(response([]));
  await act(async () => {
    render(
      <WarningsProvider>
        <MapPlacePanel
          location={LOCATION}
          event={SUNRISE}
          rating={2}
          ratingKnown
          scoresKnown
          slotIndex={slotIndexOf(CLEAR_SLOT)}
          {...props}
        />
      </WarningsProvider>,
    );
  });
}

describe('the sky block in the place panel', () => {
  it('names the sky and the event, then time, temperature and wind', async () => {
    await mount();
    const block = screen.getByTestId('map-sky-block');
    expect(within(block).getByTestId('map-sky-head')).toHaveTextContent('Clear at sunrise');
    expect(block.querySelector('svg')).toHaveAttribute('data-sky', 'CLEAR');
    // 04:10 UTC is 05:10 on the UK clock in June; 3.1 m/s is 6.9 mph.
    expect(within(block).getByTestId('map-sky-facts')).toHaveTextContent('05:10 · 2°C · 6.9 mph');
  });

  it('draws LOW, MID, HIGH and RAIN bars from the same slot, rain full at 5 mm', async () => {
    await mount({ slotIndex: slotIndexOf({ ...CLEAR_SLOT, sky: 'DRIZZLE', precipitationMm: 2.5 }) });
    const rows = screen.getAllByTestId('map-sky-bar-row');
    expect(rows.map((row) => row.dataset.bar)).toEqual(['low', 'mid', 'high', 'rain']);
    expect(rows.map((row) => row.textContent)).toEqual(['Low4%', 'Mid0%', 'High8%', 'Rain2.5 mm']);
    expect(screen.getAllByTestId('map-sky-bar-fill').map((fill) => fill.style.width))
      .toEqual(['4%', '0%', '8%', '50%']);
  });

  it('captions the cloud bars "Cloud overhead"', async () => {
    await mount();
    expect(screen.getByTestId('map-sky-bars-caption')).toHaveTextContent(/^Cloud overhead$/);
  });

  it('draws no caption over a rain bar alone', () => {
    render(<MapSkyBlock slot={{ sky: 'DRIZZLE', precipitationMm: 2 }} eventType="SUNSET" />);
    expect(screen.getAllByTestId('map-sky-bar-row')).toHaveLength(1);
    expect(screen.queryByTestId('map-sky-bars-caption')).toBeNull();
  });

  it('draws no caption when only the header line shows', () => {
    render(<MapSkyBlock slot={{ sky: 'CLEAR', lowCloudPercent: 10 }} eventType="SUNSET" headerOnly />);
    expect(screen.queryByTestId('map-sky-bars-caption')).toBeNull();
  });

  it('clamps the rain bar at full', () => {
    render(<MapSkyBlock slot={{ ...slotIndexOf({ ...CLEAR_SLOT, precipitationMm: 12 }).byId.values().next().value }} eventType="SUNSET" />);
    expect(screen.getAllByTestId('map-sky-bar-fill')[3].style.width).toBe('100%');
    expect(screen.getByTestId('map-sky-head')).toHaveTextContent('Clear at sunset');
  });

  it('draws a bar only for a figure the slot carried, never a 0 bar for a missing one', () => {
    render(<MapSkyBlock slot={{ sky: 'CLOUDY', eventTime: null, lowCloudPercent: 60 }} eventType="SUNRISE" />);
    expect(screen.getAllByTestId('map-sky-bar-row')).toHaveLength(1);
    expect(screen.queryByTestId('map-sky-facts')).toBeNull();
  });

  it('shows nothing for a missing slot or a slot with no weather (null sky)', async () => {
    await mount({ slotIndex: null });
    expect(screen.queryByTestId('map-sky-block')).toBeNull();
    document.body.innerHTML = '';
    await mount({ slotIndex: slotIndexOf({}) });
    expect(screen.queryByTestId('map-sky-block')).toBeNull();
  });

  it('shows nothing on a travel day, whose slots were collected and never forecast', async () => {
    await mount({ travelDay: true });
    expect(screen.queryByTestId('map-sky-block')).toBeNull();
  });

  it('accepts a decimal served as a string, and writes the labels in sentence case', () => {
    render(<MapSkyBlock slot={{ sky: 'DRIZZLE', precipitationMm: '2.5', lowCloudPercent: '40' }} eventType="SUNSET" />);
    const rows = screen.getAllByTestId('map-sky-bar-row');
    expect(rows.map((row) => row.textContent)).toEqual(['Low40%', 'Rain2.5 mm']);
    expect(screen.getAllByTestId('map-sky-bar-fill')[1].style.width).toBe('50%');
  });

  it('shows nothing for a night event, even with a slot index', async () => {
    await mount({ event: NIGHT });
    expect(screen.queryByTestId('map-sky-block')).toBeNull();
  });

  it('on a hide\'s comfort day prints the header line only (the comfort block has temperature and wind)', async () => {
    await mount({ location: HIDE });
    expect(screen.getByTestId('map-sky-head')).toHaveTextContent('Clear at sunrise');
    expect(screen.queryByTestId('map-sky-facts')).toBeNull();
    expect(screen.queryByTestId('map-sky-bars')).toBeNull();
  });
});
