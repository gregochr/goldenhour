import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import App from '../App.jsx';
import { getTodaysLight } from '../api/lightApi.js';

/**
 * `App` > `AppScreen` > the briefing provider: the home light and whether it is still outstanding (ux-findings-plan.md
 * F1). Without the second, a card prints one minute and then another when the light arrives.
 */

const seen = vi.hoisted(() => ({ provider: null }));

vi.mock('../components/WindowFirstShell.jsx', () => ({ default: () => null }));
vi.mock('../context/WindowFirstBriefingContext.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    WindowFirstBriefingProvider: ({ children, ...props }) => {
      seen.provider = props;
      return <div>{children}</div>;
    },
  };
});
vi.mock('../hooks/useHealthStatus.js', () => ({
  useHealthStatus: () => ({ status: 'UP', degraded: false, services: [], checkedAt: null }),
}));
vi.mock('../api/forecastApi.js', () => ({
  fetchForecasts: vi.fn(() => Promise.resolve([])),
  fetchLocations: vi.fn(() => Promise.resolve([])),
  clearForecastDetailCache: vi.fn(),
}));
vi.mock('../api/settingsApi.js', () => ({
  getSettings: vi.fn(() => Promise.resolve({ role: 'PRO_USER' })),
  getReach: vi.fn(() => Promise.resolve({})),
}));
vi.mock('../api/lightApi.js', () => ({ getTodaysLight: vi.fn() }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn(() => Promise.resolve({ nights: [], currentNightEndsAt: null })),
  getAuroraStatus: vi.fn(() => Promise.resolve(null)),
  getAuroraAlert: vi.fn(() => Promise.resolve(null)),
}));
vi.mock('../api/nlcApi.js', () => ({ getNlcSighting: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/authApi.js', () => ({ logout: vi.fn(), refreshAccessToken: vi.fn() }));

describe('App — the home light', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    localStorage.clear();
    localStorage.setItem('goldenhour_token', 'access');
    localStorage.setItem('goldenhour_refresh', 'refresh');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    seen.provider = null;
  });
  afterEach(cleanup);

  it('tells the provider the light is outstanding, then hands it the answer', async () => {
    let answer;
    getTodaysLight.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    await act(async () => { render(<App />); });
    expect(seen.provider.homeLightPending).toBe(true);
    expect(seen.provider.homeLight).toBeUndefined();

    const light = { label: 'Home', sunrise: '07:54', sunset: '15:52', civilDawn: '07:11', civilDusk: '16:34' };
    await act(async () => { answer(light); });
    expect(seen.provider.homeLightPending).toBe(false);
    expect(seen.provider.homeLight).toBe(light);
  });
});
