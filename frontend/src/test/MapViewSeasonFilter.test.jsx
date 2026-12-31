/**
 * The map's Subject row and filter by served season (place-highlights-plan.md section 4): a code and an icon the client
 * has never seen draws a chip and filters. Places and seasons are invented.
 */
import './mapViewLeafletMocks.jsx';
import { rosterHeat } from './rosterHeat.js';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import MapView from '../components/MapView.jsx';
import { SeasonsProvider } from '../context/SeasonsContext.jsx';
import { fetchSeasons } from '../api/seasons.js';

const auth = vi.hoisted(() => ({ role: 'PRO_USER' }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: auth.role }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/seasons.js', () => ({ fetchSeasons: vi.fn() }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => <div data-testid="map-labels-stub" /> }));

const TODAY = '2026-01-15';
const forecasts = () => new Map([[TODAY, {
  sunset: { rating: 4, solarEventTime: `${TODAY}T18:00:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
}]]);
const place = (name, lat, types, seasons) => ({
  name, lat, lon: -1.7, forecastsByDate: forecasts(), locationType: types, seasons,
});
const LOCATIONS = [
  place('Example Moor', 55.0, ['LANDSCAPE'], [{ code: 'MOSSFORTNIGHT', note: null }]),
  place('Example Wood', 55.1, ['WOODLAND'], []),
  place('Example Farm', 55.2, ['SEASCAPE'], [{ code: 'MOSSFORTNIGHT', note: null }]),
];
const HEAT = rosterHeat(LOCATIONS);
const SEASON = {
  code: 'MOSSFORTNIGHT', label: 'Moss fortnight', icon: 'toadstool', when: 'January', reported: null,
  windows: [{ start: '2026-01-10', end: '2026-01-20' }],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
  localStorage.clear();
  auth.role = 'PRO_USER';
  fetchSeasons.mockResolvedValue([SEASON]);
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

async function renderMap(date = TODAY) {
  await act(async () => {
    render(
      <SeasonsProvider>
        <MapView locations={LOCATIONS} date={date} forecastDates={[date]} autoEventType={null} heat={HEAT} />
      </SeasonsProvider>,
    );
  });
  fireEvent.click(screen.getByTestId('wf-filters-chip'));
}
const shown = () => Number(/(\d+) of \d+ shown/.exec(screen.getByTestId('wf-map-counts-footer').textContent)[1]);
const chip = () => screen.queryByTestId('season-filter-MOSSFORTNIGHT');

describe('MapView season filter', () => {
  it('offers a chip for a season it has never heard of, and filters to the places that have it', async () => {
    await renderMap();
    expect(chip()).toHaveAccessibleName('Moss fortnight');
    expect(shown()).toBe(3);

    fireEvent.click(chip());

    expect(chip()).toHaveAttribute('aria-pressed', 'true');
    expect(shown()).toBe(2);
    fireEvent.click(chip());
    expect(shown()).toBe(3);
  });

  it('adds to a type chip rather than narrowing it', async () => {
    await renderMap();
    fireEvent.click(chip());
    fireEvent.click(screen.getByTestId('location-type-filter-WOODLAND'));

    expect(shown()).toBe(3);
  });

  it('is cleared by Clear all', async () => {
    await renderMap();
    fireEvent.click(chip());
    fireEvent.click(screen.getByTestId('clear-all-filters'));

    expect(chip()).toHaveAttribute('aria-pressed', 'false');
    expect(shown()).toBe(3);
  });

  it('draws no chip when the season is not on at the date on screen', async () => {
    await renderMap('2026-02-15');

    expect(chip()).toBeNull();
  });

  it('is locked for a Lite reader', async () => {
    auth.role = 'LITE_USER';
    await renderMap();

    expect(chip()).toBeDisabled();
    expect(chip()).toHaveAttribute('title', 'The Moss fortnight filter is part of Pro');
  });
});
