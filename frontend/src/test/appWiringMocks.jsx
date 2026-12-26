/**
 * For the suites that read what `App` hands the briefing provider or the settings dialog: resolved-empty API modules and
 * a stand-in provider that records its props on {@link seen}. Import before `App`; each suite supplies its own shell.
 */
import React from 'react';
import { vi } from 'vitest';

// A plain object: vitest refuses to export a `vi.hoisted` value, and the factories below only run once `App` is imported.
export const seen = { modal: null, provider: null, closeFocus: null };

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
vi.mock('../api/lightApi.js', () => ({ getTodaysLight: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn(() => Promise.resolve({ nights: [], currentNightEndsAt: null })),
  getAuroraStatus: vi.fn(() => Promise.resolve(null)),
  getAuroraAlert: vi.fn(() => Promise.resolve(null)),
}));
vi.mock('../api/nlcApi.js', () => ({ getNlcSighting: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/authApi.js', () => ({ logout: vi.fn(), refreshAccessToken: vi.fn() }));
