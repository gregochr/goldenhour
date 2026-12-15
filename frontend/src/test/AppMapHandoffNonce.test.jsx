/**
 * `App.jsx`'s `openMapTabFromPlan` draws a FRESH nonce for every press, on both branches (plan and in place).
 * A repeated door is told apart from the last one only by that nonce, so a handoff that reused it would be
 * read as already handled. Same harness as `AppOpenMapTabFromPlan.test.jsx`: the shell and the map pane are
 * stubbed, and the payload App builds is read off the pane's `handoff` prop.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import App from '../App.jsx';
import { ukDateStrOffset } from '../utils/mapDates.js';

vi.mock('../api/forecastApi.js', () => ({
  fetchForecasts: vi.fn(),
  fetchLocations: vi.fn(),
  clearForecastDetailCache: vi.fn(),
}));
vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: vi.fn() }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({
  getSettings: vi.fn(),
  getReach: vi.fn(),
  getDriveTimes: vi.fn(),
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  refreshDriveTimes: vi.fn(),
}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn() }));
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

const TOMORROW = ukDateStrOffset(1);
const PLAN_DOOR = { date: TOMORROW, targetType: 'SUNSET', region: 'Lake District', locationName: 'Bamburgh' };
const IN_PLACE_DOOR = { date: TOMORROW, targetType: 'SUNSET', locationName: 'Bamburgh', inPlace: true };

vi.mock('../components/WindowFirstShell.jsx', () => ({
  default: (props) => (
    <div data-testid="stub-shell">
      <button type="button" onClick={() => props.onOpenMapTab?.(PLAN_DOOR)}>press plan door</button>
      <button type="button" onClick={() => props.onOpenMapTab?.(IN_PLACE_DOOR)}>press in-place door</button>
      {props.mapPane}
    </div>
  ),
}));

const MapPaneStub = { lastProps: null };
vi.mock('../components/WindowFirstMapPane.jsx', () => ({
  default: (props) => { MapPaneStub.lastProps = props; return <div data-testid="stub-map-pane" />; },
}));

import { fetchForecasts, fetchLocations } from '../api/forecastApi.js';
import { getDailyBriefing } from '../api/briefingApi.js';
import { getAllEvaluationScores } from '../api/briefingEvaluationApi.js';
import { getSettings, getReach, getDriveTimes } from '../api/settingsApi.js';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';
import { getAuroraStatus } from '../api/auroraApi.js';
import { getNlcSighting } from '../api/nlcApi.js';
import { getAstroConditions } from '../api/astroApi.js';
import { getAlmanac } from '../api/almanacApi.js';
import { getTodaysLight } from '../api/lightApi.js';

const LOCATION_META = [
  {
    id: 7, name: 'Bamburgh', lat: 55.608, lon: -1.719, enabled: true,
    locationType: ['SEASCAPE'], tideType: ['HIGH'], solarEventType: ['SUNRISE', 'SUNSET'],
    bortleClass: 4, region: { name: 'Northumberland' },
  },
];

const forecastRow = (targetType) => ({
  locationName: 'Bamburgh',
  locationLat: '55.608',
  locationLon: '-1.719',
  targetDate: TOMORROW,
  targetType,
  forecastRunAt: '2026-01-01T06:00:00',
  rating: 3,
});

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
  MapPaneStub.lastProps = null;
  fetchForecasts.mockReset().mockResolvedValue([forecastRow('SUNRISE'), forecastRow('SUNSET')]);
  fetchLocations.mockReset().mockResolvedValue(LOCATION_META);
  getDailyBriefing.mockReset().mockResolvedValue(null);
  getAllEvaluationScores.mockReset().mockResolvedValue([]);
  getSettings.mockReset().mockResolvedValue({});
  getReach.mockReset().mockResolvedValue([]);
  getDriveTimes.mockReset().mockResolvedValue({});
  fetchTravelDayRanges.mockReset().mockResolvedValue([]);
  getAuroraStatus.mockReset().mockResolvedValue(null);
  getNlcSighting.mockReset().mockResolvedValue(null);
  getAstroConditions.mockReset().mockResolvedValue(null);
  getAlmanac.mockReset().mockResolvedValue({ entries: [] });
  getTodaysLight.mockReset().mockResolvedValue(null);
  window.requestIdleCallback = () => 1;
  window.cancelIdleCallback = () => {};
});

afterEach(() => {
  vi.restoreAllMocks();
  delete window.requestIdleCallback;
  delete window.cancelIdleCallback;
});

const press = async (name) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
  return MapPaneStub.lastProps.handoff;
};

describe('App — every map handoff draws a fresh nonce', () => {
  it('gives two presses of the same plan door different nonces, and the second one is higher', async () => {
    localStorage.setItem('goldenhour_token', 'test-token');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    render(<App />);
    await screen.findByTestId('stub-map-pane');

    const first = await press('press plan door');
    const second = await press('press plan door');

    expect(first.source).toBe('plan');
    expect(second.source).toBe('plan');
    expect(second.nonce).not.toBe(first.nonce);
    expect(second.nonce).toBe(first.nonce + 1);
  });

  it('gives two presses of the same in-place door different nonces, and the second one is higher', async () => {
    localStorage.setItem('goldenhour_token', 'test-token');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    render(<App />);
    await screen.findByTestId('stub-map-pane');

    const first = await press('press in-place door');
    const second = await press('press in-place door');

    expect(first.source).toBe('map');
    expect(second.source).toBe('map');
    expect(second.nonce).not.toBe(first.nonce);
    expect(second.nonce).toBe(first.nonce + 1);
  });

  it('shares one counter between the two branches', async () => {
    localStorage.setItem('goldenhour_token', 'test-token');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    render(<App />);
    await screen.findByTestId('stub-map-pane');

    const plan = await press('press plan door');
    const inPlace = await press('press in-place door');

    expect(inPlace.nonce).toBe(plan.nonce + 1);
  });

  it('puts the nonce last in the payload, after every door field', async () => {
    localStorage.setItem('goldenhour_token', 'test-token');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    render(<App />);
    await screen.findByTestId('stub-map-pane');

    const plan = await press('press plan door');
    expect(Object.keys(plan)).toEqual([
      'source', 'eventType', 'date', 'region', 'minRating', 'limitMinutes', 'locationName', 'nonce',
    ]);
    const inPlace = await press('press in-place door');
    expect(Object.keys(inPlace)).toEqual(['source', 'eventType', 'date', 'locationName', 'nonce']);
  });
});
