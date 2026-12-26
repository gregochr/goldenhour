/**
 * The app mocks and render helper of `MapViewAuroraNight` and `MapViewViewline`: admin auth, the aurora hooks and APIs,
 * and the chrome that draws nothing under test. Import it before `MapView`.
 */
import React from 'react';
import { vi } from 'vitest';
import { act, render } from '@testing-library/react';
import MapView from '../components/MapView.jsx';

const kit = vi.hoisted(() => ({
  aurora: {
    status: null,
    liteAlert: undefined,
    availableDates: [],
    viewlineCalls: [],
    // A stable reference, or MapView's effects re-run forever on a fresh object each render.
    viewline: {
      points: [
        { longitude: -5, latitude: 54 },
        { longitude: 0, latitude: 55 },
      ],
      summary: 'Visible as far south as northern England',
      southernmostLatitude: 54,
      forecastTime: '2026-08-13T22:00:00Z',
      active: true,
    },
  },
  useAuth: { current: null },
}));

/**
 * What the mocked hooks and API answer with. `status` and `liteAlert` must stay the same object within a test;
 * `viewlineCalls` records every argument list `useAuroraViewline` was handed.
 */
export const aurora = kit.aurora;
/** The auth hook; a test re-points it with `mockReturnValue`. */
export const mockUseAuth = vi.fn().mockReturnValue({ role: 'ADMIN' });
kit.useAuth.current = mockUseAuth;

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: (...args) => kit.useAuth.current(...args) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../hooks/useAuroraStatus.js', () => ({
  useAuroraStatus: () => ({ status: kit.aurora.status, liteAlert: kit.aurora.liteAlert }),
}));
vi.mock('../hooks/useAuroraViewline.js', () => ({
  useAuroraViewline: (...args) => {
    kit.aurora.viewlineCalls.push(args);
    return { viewline: kit.aurora.viewline };
  },
}));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn(() => Promise.resolve(kit.aurora.availableDates)),
}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
  getAstroAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({}));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: ({ text }) => <span data-testid="infotip-text">{text}</span> }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({
  default: ({ viewline }) => (viewline ? <div data-testid="aurora-viewline-overlay" /> : null),
}));

/**
 * Renders `MapView`; `withProps` re-renders it with the same base props plus the given ones (`rerender` replaces the
 * whole element rather than merging into it).
 */
export async function renderMapView(props) {
  let result;
  await act(async () => { result = render(<MapView {...props} />); });
  const withProps = async (nextOverrides) => {
    await act(async () => { result.rerender(<MapView {...props} {...nextOverrides} />); });
  };
  return { ...result, props, withProps };
}
