import { vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

// The set-up the Runs view's suites share: the mocked network and auth, the captured poll timers, the fixtures' first
// day and the reader's two moves (open a run, start a run). Import it BEFORE the view, so the mocks are in place.

vi.mock('../api/runsApi.js', () => ({
  fetchRuns: vi.fn(), fetchJobRun: vi.fn(), fetchRunDay: vi.fn(), fetchRunCalendar: vi.fn(), fetchRunCalls: vi.fn(),
  fetchRunCost: vi.fn(), fetchRunTiming: vi.fn(),
}));
vi.mock('../api/pipelineRunApi.js', () => ({ fetchPipelineRunDetail: vi.fn() }));
vi.mock('../api/metricsApi', () => ({
  getApiCalls: vi.fn(), getBatchSummary: vi.fn(), getDispositionBreakdown: vi.fn(),
}));
vi.mock('../api/batchApi', () => ({ getRegions: vi.fn(), submitScheduledBatch: vi.fn(), submitJfdiBatch: vi.fn() }));
vi.mock('../api/forecastApi', () => ({ refreshTideData: vi.fn(), backfillTideData: vi.fn(), fetchLocations: vi.fn() }));
vi.mock('../api/auroraApi', () => ({ enrichBortle: vi.fn() }));
vi.mock('../api/briefingApi.js', () => ({ runBriefing: vi.fn() }));
vi.mock('../api/runProgressApi', () => ({ subscribeToRunProgress: vi.fn(() => () => {}) }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ isAdmin: true, role: 'ADMIN' }) }));
// The dialog's answer can arrive long after it has gone, so its callback is kept for a test to call.
const aurora = vi.hoisted(() => ({ onComplete: null }));
vi.mock('../components/AuroraForecastModal', () => ({
  default: ({ onClose, onComplete }) => {
    aurora.onComplete = onComplete;
    return <div role="dialog" aria-label="Aurora forecast"><button type="button" onClick={onClose}>close</button></div>;
  },
}));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null, loading: false }) }));
// jsdom has no layout: the split breakpoint (1000px) is decided here, wide unless a test says otherwise.
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

import RunsView from '../components/runs/RunsView.jsx';
import { setRewind } from '../utils/rewind.js';
import { cycleDetail, jobDetail, runsPage } from './runsFixtures.js';
import { cycleDayRow, dayResponse, dayRow } from './runsDayFixtures.js';
import { fetchRuns, fetchJobRun, fetchRunDay, fetchRunCalls } from '../api/runsApi.js';
import { fetchPipelineRunDetail } from '../api/pipelineRunApi.js';
import { getApiCalls, getBatchSummary, getDispositionBreakdown } from '../api/metricsApi';
import { getRegions } from '../api/batchApi';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import { fetchLocations } from '../api/forecastApi';

export const noop = () => {};

/** Answers the aurora dialog's run as the dialog last offered to, whether or not it is still there. */
export const completeAuroraRun = (result) => aurora.onComplete(result);

/** The intervals the Runs view sets, captured so a test can fire one without waiting 60 real seconds. */
let intervals;

function captureIntervals() {
  intervals = [];
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  vi.spyOn(globalThis, 'setInterval').mockImplementation((fn, ms, ...rest) => {
    if (ms === 60000 || ms === 15000) {
      const handle = { fn, ms, cleared: false, id: 9_000_000 + intervals.length };
      intervals.push(handle);
      return handle.id;
    }
    return realSet(fn, ms, ...rest);
  });
  vi.spyOn(globalThis, 'clearInterval').mockImplementation((id) => {
    const handle = intervals.find((h) => h.id === id);
    if (handle) handle.cleared = true;
    else realClear(id);
  });
}

/** The polls currently running (not yet cleared): the live head's, and the Day view's while it is on today. */
export const livePolls = () => intervals.filter((h) => !h.cleared);

/** Fires every running poll once, as their timers would. */
export async function tick() {
  await act(async () => { livePolls().forEach((h) => h.fn()); });
}

export const FIRST_DAY = [
  cycleDayRow({ status: 'RUNNING', endedAt: null, durationSeconds: null }),
  dayRow({ id: 'job-9001', jobRunId: 9001 }),
  dayRow({
    id: 'job-9002', jobRunId: 9002, type: 'BRIEFING', typeLabel: 'Daily briefing', name: 'Briefing refresh',
    startedAt: '2026-11-02T13:22:00Z', durationSeconds: 48,
  }),
];

export function renderView(props = {}) {
  return render(<RunsView activeRunId={null} onActiveRunChange={noop} onActiveRunClear={noop} {...props} />);
}

/** Opens a Day row's detail panel the way a reader does: expand the row, then follow "Open run detail". */
export async function openRun(id) {
  fireEvent.click(await screen.findByTestId(`runs-day-row-${id}`));
  fireEvent.click(await screen.findByTestId(`runs-row-${id}`));
}

/** Chooses a Start a run option and presses Start. */
export async function chooseAndStart(key) {
  fireEvent.click(await screen.findByTestId(`start-option-${key}`));
  await act(async () => { fireEvent.click(screen.getByTestId('start-run-submit')); });
}

/** The set-up every Runs view suite starts from: an empty live head, the first day, no runs started. */
export function seedRunsView() {
  vi.clearAllMocks();
  window.location.hash = '#manage/runs';
  window.localStorage.clear();
  setRewind(null);
  useIsSplitLayout.mockReturnValue(true);
  captureIntervals();
  fetchRuns.mockResolvedValue(runsPage([]));
  fetchRunDay.mockResolvedValue(dayResponse(FIRST_DAY));
  fetchRunCalls.mockResolvedValue({ runId: 'job-9001', logged: true, services: [] });
  fetchJobRun.mockResolvedValue(jobDetail({ id: 9001 }));
  fetchPipelineRunDetail.mockResolvedValue(cycleDetail());
  getApiCalls.mockResolvedValue({ data: [] });
  getBatchSummary.mockRejectedValue(new Error('not a batch'));
  getDispositionBreakdown.mockResolvedValue({ data: { jobRunId: 0, totalCount: 0, countsByDisposition: {}, entries: [] } });
  getRegions.mockResolvedValue([]);
  fetchLocations.mockResolvedValue([]);
}

/** Puts back what {@link seedRunsView} changed. */
export function restoreRunsView() {
  vi.restoreAllMocks();
  setRewind(null);
}
