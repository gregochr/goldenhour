import { vi } from 'vitest';

// The network, the auth and the two layout hooks every Runs view suite replaces. Import it BEFORE the view, so the
// mocks are in place. A mock only one suite needs stays in that suite.

vi.mock('../api/runsApi.js', () => ({
  fetchRuns: vi.fn(), fetchJobRun: vi.fn(), fetchRunDay: vi.fn(), fetchRunCalendar: vi.fn(), fetchRunCalls: vi.fn(),
  fetchRunCost: vi.fn(), fetchRunTiming: vi.fn(), fetchRunWeatherCalls: vi.fn(),
}));
vi.mock('../api/pipelineRunApi.js', () => ({ fetchPipelineRunDetail: vi.fn() }));
vi.mock('../api/metricsApi', () => ({
  getApiCalls: vi.fn(), getBatchSummary: vi.fn(), getDispositionBreakdown: vi.fn(),
  getAskMetrics: vi.fn(() => new Promise(() => {})),
}));
vi.mock('../api/batchApi', () => ({ getRegions: vi.fn(), submitScheduledBatch: vi.fn(), submitJfdiBatch: vi.fn() }));
vi.mock('../api/forecastApi', () => ({ refreshTideData: vi.fn(), backfillTideData: vi.fn(), fetchLocations: vi.fn() }));
vi.mock('../api/auroraApi', () => ({ enrichBortle: vi.fn() }));
vi.mock('../api/briefingApi.js', () => ({ runBriefing: vi.fn() }));
vi.mock('../api/runProgressApi', () => ({ subscribeToRunProgress: vi.fn(() => () => {}) }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ isAdmin: true, role: 'ADMIN' }) }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null, loading: false }) }));
// jsdom has no layout: the split breakpoint (1000px) is decided by the suite.
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));
// The dialog's answer can arrive long after it has gone, so its callback is kept for a test to call.
const aurora = vi.hoisted(() => ({ onComplete: null }));
vi.mock('../components/AuroraForecastModal', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ onClose, onComplete }) => {
      aurora.onComplete = onComplete;
      return createElement('div', { role: 'dialog', 'aria-label': 'Aurora forecast' },
        createElement('button', { type: 'button', onClick: onClose }, 'close'));
    },
  };
});

/** Answers the aurora dialog's run as the dialog last offered to, whether or not it is still there. */
export const completeAuroraRun = (result) => aurora.onComplete(result);
