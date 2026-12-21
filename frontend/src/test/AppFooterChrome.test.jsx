import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  render, screen, fireEvent, waitFor,
} from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';

/**
 * The page footer's two attributes, pinned at the App seam (shell-app-split-plan.md A2, characterisation): the footer
 * is `hidden` while Operations is open and shown when it closes (nothing tested `hidden` before), and `inert` while
 * the map view is open. The shell is a stub that drives the two App props the footer reads: `onScreenChange` (the map
 * view) and `onOpenOperations` / `onCloseOperations` (the Operations route).
 */

vi.mock('../components/WindowFirstShell.jsx', () => ({
  default: ({ onScreenChange, onOpenOperations, onCloseOperations }) => (
    <div data-testid="shell-stub">
      <button type="button" onClick={() => onScreenChange('map')}>stub open map view</button>
      <button type="button" onClick={() => onScreenChange('plan')}>stub close map view</button>
      <button type="button" onClick={() => onOpenOperations()}>stub open operations</button>
      <button type="button" onClick={() => onCloseOperations()}>stub close operations</button>
    </div>
  ),
}));

const streams = {};
vi.mock('../utils/createEventSource.js', () => ({
  default: (path, params, handlers) => {
    streams[path] = handlers;
    return () => {};
  },
}));

vi.mock('../api/forecastApi.js', () => ({
  fetchForecasts: vi.fn(),
  fetchForecastsForDate: vi.fn(),
  fetchLocations: vi.fn(),
  clearForecastDetailCache: vi.fn(),
}));
vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: vi.fn() }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({
  getSettings: vi.fn(),
  getReach: vi.fn(),
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  refreshDriveTimes: vi.fn(),
  markComingUpSeen: vi.fn(),
}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn() }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraStatus: vi.fn(),
  getAuroraAlert: vi.fn().mockResolvedValue(null),
}));
vi.mock('../api/nlcApi.js', () => ({ getNlcSighting: vi.fn() }));
vi.mock('../api/astroApi.js', () => ({ getAstroConditions: vi.fn() }));
vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(), ALMANAC_DAYS: 90 }));
vi.mock('../api/lightApi.js', () => ({ getTodaysLight: vi.fn() }));
vi.mock('../api/authApi.js', () => ({
  login: vi.fn(),
  logout: vi.fn(),
  changePassword: vi.fn(),
  refreshAccessToken: vi.fn(),
  register: vi.fn(),
  resendVerification: vi.fn(),
  verifyEmail: vi.fn(),
  setPasswordForNewUser: vi.fn(),
  submitWaitlist: vi.fn(),
}));
vi.mock('../components/MapView.jsx', () => ({
  default: () => <div data-testid="overlay-map-stub" />,
}));
vi.mock('../components/ManageView.jsx', () => ({
  default: () => <div data-testid="manage-stub" />,
}));

import {
  fetchForecasts, fetchLocations,
} from '../api/forecastApi.js';
import { getDailyBriefing } from '../api/briefingApi.js';
import { getAllEvaluationScores } from '../api/briefingEvaluationApi.js';
import { getSettings, getReach } from '../api/settingsApi.js';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';
import { getAuroraStatus } from '../api/auroraApi.js';
import { getNlcSighting } from '../api/nlcApi.js';
import { getAstroConditions } from '../api/astroApi.js';
import { getAlmanac } from '../api/almanacApi.js';
import { getTodaysLight } from '../api/lightApi.js';

const SETTINGS = {
  role: 'ADMIN', homePostcode: null, homePlaceName: null, homeLatitude: null,
  homeLongitude: null, driveTimesCalculatedAt: null,
  comingUpLastSeenDate: null,
};
const LENS = {
  tier: { id: '45', limitMinutes: 45, label: '45 min' }, tierId: '45',
  defaultTier: { id: '45', limitMinutes: 45, label: '45 min' }, defaultTierId: '45',
  weekend: false, overridden: false, locked: false, selectTier: vi.fn(), resetToDefault: vi.fn(),
};
const ctx = () => ({
  briefing: { generatedAt: '2026-08-14T12:00:00', days: [] },
  loading: false, windowCards: [], paneItems: [], upcomingEvents: [], travelDayDates: new Set(),
  reachById: new Map(), effectiveReachById: new Map(), isPro: true, isLiteUser: false,
  evaluationScores: new Map(), scoresLoaded: true, scoreRows: [], scoreIndex: new Map(),
  heatStripCards: [], heatSpots: [], heatPointSets: new Map(), regionSeries: new Map(),
  todayStr: '2026-08-14', tomorrowStr: '2026-08-15', reachLens: LENS,
  ratingLens: { floor: { id: 'any', min: null, label: 'Any rating' }, floorId: 'any', minRating: null, selectFloor: vi.fn() },
  homePlace: null, origin: null, setOrigin: vi.fn(), regions: [],
  comingUpLastSeenDate: '2026-08-14', setComingUpLastSeenAt: vi.fn(),
});


describe('App — the footer is hidden under Operations and inert under the map view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = '';
    fetchForecasts.mockResolvedValue([]);
    fetchLocations.mockResolvedValue([]);
    getDailyBriefing.mockResolvedValue(null);
    getAllEvaluationScores.mockResolvedValue([]);
    getSettings.mockResolvedValue(SETTINGS);
    getReach.mockResolvedValue({ reach: [] });
    fetchTravelDayRanges.mockResolvedValue([]);
    getAuroraStatus.mockResolvedValue(null);
    getNlcSighting.mockResolvedValue(null);
    getAstroConditions.mockResolvedValue(null);
    getAlmanac.mockResolvedValue({ entries: [], bands: null });
    getTodaysLight.mockResolvedValue(null);
    localStorage.setItem('goldenhour_token', 'test-token');
    localStorage.setItem('goldenhour_role', 'ADMIN');
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(ctx());
  });

  afterEach(() => {
    window.location.hash = '';
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

  it('is hidden while Operations is open and shown again when it closes', async () => {
    render(<App />);
    await screen.findByTestId('shell-stub');
    expect(screen.getByRole('contentinfo')).not.toHaveAttribute('hidden');

    press('stub open operations');
    await waitFor(() => expect(screen.getByRole('contentinfo', { hidden: true })).toHaveAttribute('hidden'));

    press('stub close operations');
    await waitFor(() => expect(screen.getByRole('contentinfo')).not.toHaveAttribute('hidden'));
  });

  it('is inert while the map view is open and live again when it closes', async () => {
    render(<App />);
    await screen.findByTestId('shell-stub');
    expect(screen.getByRole('contentinfo')).not.toHaveAttribute('inert');

    press('stub open map view');
    expect(screen.getByRole('contentinfo')).toHaveAttribute('inert');
    // The map view does not hide it: the page behind the view keeps its layout.
    expect(screen.getByRole('contentinfo')).not.toHaveAttribute('hidden');

    press('stub close map view');
    expect(screen.getByRole('contentinfo')).not.toHaveAttribute('inert');
  });
});
