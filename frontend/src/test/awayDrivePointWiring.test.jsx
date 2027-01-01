/**
 * Away from home, from the served location to the card's drive line: `useForecasts` keeps the drive-point fields, the
 * provider's away reach map reads them off that roster, and the card prints them.
 *
 * <p>What breaks if these fail: the card stops naming where an away drive is measured to; "go" navigates to the pin
 * while the minutes are to the drive point (at home too); a place with no road route reads as still being measured.
 */
import React, { useEffect } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, render, screen,
} from '@testing-library/react';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useForecasts } from '../hooks/useForecasts.js';
import MapPlaceActions from '../components/map/MapPlaceActions.jsx';
import { AWAY_MATRIX, AWAY_REGION, SERVED_LOCATIONS } from './servedAwayRoster.js';

vi.mock('../api/forecastApi.js', () => ({
  fetchForecasts: vi.fn(() => Promise.resolve([])),
  fetchForecastsForDate: vi.fn(() => Promise.resolve([])),
  fetchLocations: vi.fn(() => Promise.resolve([])),
}));
vi.mock('../api/briefingApi.js', () => ({
  getDailyBriefing: vi.fn(() => Promise.resolve({ generatedAt: '2026-01-15T06:00:00', days: [], renderedEvents: [] })),
}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn(() => Promise.resolve([])) }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: vi.fn(() => Promise.resolve([])) }));
vi.mock('../api/settingsApi.js', () => ({
  getReach: vi.fn(() => Promise.resolve([])),
  getSettings: vi.fn(() => Promise.resolve({ homePostcode: null, homePlaceName: null })),
}));
vi.mock('../api/regionApi.js', () => ({
  fetchRegions: vi.fn(() => Promise.resolve([])),
  fetchRegionDriveTimes: vi.fn(() => Promise.resolve({})),
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));

const seen = { context: null };

/** The card's actions for one place, fed as `MapView` feeds them: the roster's row and the reach map's entry. */
function Card({ locations, name }) {
  const context = useWindowFirstBriefing();
  useEffect(() => { seen.context = context; });
  const location = locations.find((l) => l.name === name);
  if (!location) return null;
  const entry = context.effectiveReachById.get(location.id);
  return (
    <MapPlaceActions
      location={location}
      driveMinutes={entry?.driveMinutes ?? null}
      driveTo={entry?.driveTo ?? null}
      walkMinutes={entry?.walkMinutes ?? null}
      className="x"
      onZoom={() => {}}
    />
  );
}

function App({ name }) {
  const { locations } = useForecasts();
  return (
    <WindowFirstBriefingProvider locations={locations}>
      <Card locations={locations} name={name} />
    </WindowFirstBriefingProvider>
  );
}

async function renderAway(name) {
  await act(async () => { render(<App name={name} />); });
  await act(async () => { seen.context.setOrigin(AWAY_REGION); });
}

describe('the away drive line, from the served location', () => {
  beforeEach(async () => {
    localStorage.clear();
    seen.context = null;
    const { fetchLocations } = await import('../api/forecastApi.js');
    fetchLocations.mockResolvedValue(SERVED_LOCATIONS);
    const { fetchRegions, fetchRegionDriveTimes } = await import('../api/regionApi.js');
    fetchRegions.mockResolvedValue([AWAY_REGION]);
    fetchRegionDriveTimes.mockResolvedValue(AWAY_MATRIX);
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('names the drive point and navigates to it', async () => {
    await renderAway('Bamburgh');

    expect(screen.getByRole('link')).toHaveTextContent('55 min drive to Mardale Head');
    expect(screen.getByRole('link')).toHaveAttribute('href', expect.stringContaining('54.49,-2.82'));
  });

  it('names nothing for a place without a drive point, and navigates to the pin', async () => {
    await renderAway('Tynemouth');

    expect(screen.getByRole('link')).toHaveTextContent('40 min drive to Tynemouth');
    expect(screen.getByRole('link')).toHaveAttribute('href', expect.stringContaining('55.02,-1.42'));
  });

  it.each([['Wastwater', 'UNROUTABLE'], ['Kelso', 'PENDING']])(
    '%s, with no matrix row, is %s', async (name, status) => {
      await renderAway(name);
      const id = SERVED_LOCATIONS.find((l) => l.name === name).id;

      expect(seen.context.effectiveReachById.get(id)).toMatchObject({ driveMinutes: null, driveStatus: status });
      expect(screen.getByRole('link')).not.toHaveTextContent(/\d+ ?(h|min) drive/);
    },
  );

  it('at home, prints the served drive point as before and now navigates to it', async () => {
    const { getReach } = await import('../api/settingsApi.js');
    getReach.mockResolvedValueOnce([
      {
        locationId: 1, driveMinutes: 80, distanceMiles: 20, driveStatus: 'MEASURED', driveTo: 'Mardale Head',
      },
    ]);

    await act(async () => { render(<App name="Bamburgh" />); });

    expect(screen.getByRole('link')).toHaveTextContent('1h 20min drive to Mardale Head');
    expect(screen.getByRole('link')).toHaveAttribute('href', expect.stringContaining('54.49,-2.82'));
  });
});
