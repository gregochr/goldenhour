/**
 * The harness of the lock suites (WindowFirstMapPaneDriveLocked, WindowFirstMapPaneTideLocked): the real briefing
 * provider and pane over a `MapView` stub and stubbed reads. Import it before the provider and the pane.
 */
import React from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import WindowFirstMapPane from '../components/WindowFirstMapPane.jsx';
import { WindowFirstBriefingProvider } from '../context/WindowFirstBriefingContext.jsx';
import { getDailyBriefing } from '../api/briefingApi.js';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';
import { getAllEvaluationScores } from '../api/briefingEvaluationApi.js';
import { getReach, getSettings } from '../api/settingsApi.js';
import { fetchRegions, fetchRegionDriveTimes } from '../api/regionApi.js';

const kit = vi.hoisted(() => ({ MapStub: { lastProps: null }, account: { role: 'LITE_USER' } }));

/** `lastProps` is what the stubbed map was last handed. */
export const MapStub = kit.MapStub;
/** The reader's role; a test sets `account.role` before it renders. */
export const account = kit.account;

vi.mock('../components/MapView.jsx', () => ({
  default: (props) => {
    kit.MapStub.lastProps = props;
    return <div data-testid="stub-map" />;
  },
}));
vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: vi.fn() }));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn() }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({ getReach: vi.fn(), getSettings: vi.fn() }));
vi.mock('../api/regionApi.js', () => ({ fetchRegions: vi.fn(), fetchRegionDriveTimes: vi.fn() }));
vi.mock('../api/outcomeRatingApi.js', () => ({
  fetchMyRatings: vi.fn(() => new Promise(() => {})),
  putRating: vi.fn(),
}));

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: kit.account.role }) }));

export const DATES = ['2026-08-11', '2026-08-12'];

/** Renders the pane under the real provider, beside the suite's own context probe. */
export function renderPaneUnderProvider(Probe) {
  return render(
    <WindowFirstBriefingProvider>
      <Probe />
      <WindowFirstMapPane locations={[]} dates={DATES} selectedDate={DATES[0]} onSelectDate={vi.fn()} />
    </WindowFirstBriefingProvider>,
  );
}

/** Empties the stub and storage, and answers every read with nothing. */
export function arrangeLockSuite() {
  MapStub.lastProps = null;
  localStorage.clear();
  getDailyBriefing.mockReset();
  getDailyBriefing.mockResolvedValue({ generatedAt: '2026-08-11T12:00:00', days: [], renderedEvents: [] });
  fetchTravelDayRanges.mockReset();
  fetchTravelDayRanges.mockResolvedValue([]);
  getAllEvaluationScores.mockReset();
  getAllEvaluationScores.mockResolvedValue([]);
  getReach.mockReset();
  getReach.mockResolvedValue([]);
  getSettings.mockReset();
  getSettings.mockResolvedValue({ homePostcode: null, homePlaceName: null });
  fetchRegions.mockReset();
  fetchRegions.mockResolvedValue([]);
  fetchRegionDriveTimes.mockReset();
  fetchRegionDriveTimes.mockResolvedValue({});
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
}
