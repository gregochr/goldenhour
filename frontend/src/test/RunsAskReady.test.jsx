import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  render, screen, fireEvent, waitFor,
} from '@testing-library/react';
import './runsViewMocks.js';
import RunsView from '../components/runs/RunsView.jsx';
import { runsPage } from './runsFixtures.js';
import { dayResponse } from './runsDayFixtures.js';
import { costResponse } from './runsCostTimingFixtures.js';
import {
  fetchRuns, fetchRunDay, fetchRunCost, fetchRunCalendar,
} from '../api/runsApi.js';
import { getAskMetrics } from '../api/metricsApi';
import { getRegions } from '../api/batchApi';
import { fetchLocations } from '../api/forecastApi';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';

// The "Ask ready questions" panel under Operations → Runs → Cost trends (ask-follow-ups-plan.md §4), through the
// whole view with the network mocked at the API modules.

const noop = () => {};

const metrics = (over = {}) => ({
  data: {
    days: 30,
    readyOpens: [
      {
        id: 'BEST_WEEKEND', text: 'Best spot this weekend?', opens: 4, adminOpens: 3, proOpens: 1,
      },
      {
        id: 'SNOW_TOPS', text: 'Is there snow on the tops?', opens: 0, adminOpens: 0, proOpens: 0,
      },
    ],
    outcomes: { READY_MATCH: 6, CLAUDE_OK: 2 },
    typedSpendGbp: 0.02,
    readySpendGbp: 1.19,
    from: '2026-10-04',
    readyOpensSince: '2026-10-04',
    ...over,
  },
});

function openCost() {
  window.location.hash = '#manage/runs?view=cost';
  return render(<RunsView activeRunId={null} onActiveRunChange={noop} onActiveRunClear={noop} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T09:26:00Z'));
  useIsSplitLayout.mockReturnValue(true);
  fetchRuns.mockResolvedValue(runsPage([]));
  fetchRunDay.mockResolvedValue(dayResponse([]));
  fetchRunCost.mockResolvedValue(costResponse());
  fetchRunCalendar.mockResolvedValue({ month: '2026-11', days: [], maxSpendGbp: 0, earliestDay: '2026-09-20' });
  getRegions.mockResolvedValue([]);
  fetchLocations.mockResolvedValue([]);
  getAskMetrics.mockResolvedValue(metrics());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Ask ready questions panel', () => {
  it('asks for 30 days and lists every question with its count, zeros included, and both spends', async () => {
    openCost();

    await screen.findByTestId('runs-ask-row-BEST_WEEKEND');
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(
      expect.arrayContaining(['Question', 'You', 'Pro']),
    );
    const cells = (id) => [...screen.getByTestId(`runs-ask-row-${id}`).children].map((c) => c.textContent);
    expect(cells('BEST_WEEKEND')).toEqual(['Best spot this weekend?', '3', '1']);
    expect(cells('SNOW_TOPS')).toEqual(['Is there snow on the tops?', '0', '0']);
    expect(screen.getByTestId('runs-ask-matched')).toHaveTextContent(
      'Typed questions that a ready answer covered: 6 (yours included)',
    );
    expect(screen.getByTestId('runs-ask-spend')).toHaveTextContent(
      'In the last 30 days, ready answers cost £1.19 and typed questions £0.02.',
    );
    expect(screen.queryByTestId('runs-ask-since')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ask ready questions, last 30 days' })).toBeInTheDocument();
    expect(getAskMetrics).toHaveBeenCalledWith(30);
  });

  it('says none has been opened when every count is zero, and still shows the spend', async () => {
    getAskMetrics.mockResolvedValue(metrics({
      readyOpens: [{
        id: 'SNOW_TOPS', text: 'Snow?', opens: 0, adminOpens: 0, proOpens: 0,
      }],
    }));
    openCost();

    expect(await screen.findByTestId('runs-ask-none')).toHaveTextContent(
      'No ready question has been opened in the last 30 days',
    );
    expect(screen.queryByTestId('runs-ask-row-SNOW_TOPS')).not.toBeInTheDocument();
    expect(screen.getByTestId('runs-ask-spend')).toBeInTheDocument();
  });

  it('says when counting began while that is later than the first day of the window', async () => {
    getAskMetrics.mockResolvedValue(metrics({ readyOpensSince: '2026-12-28' }));
    openCost();

    expect(await screen.findByTestId('runs-ask-since')).toHaveTextContent('Counted since 28 December.');
  });

  it('says nothing about a start date while nothing has ever been counted', async () => {
    getAskMetrics.mockResolvedValue(metrics({ readyOpensSince: null }));
    openCost();

    await screen.findByTestId('runs-ask-table');
    expect(screen.queryByTestId('runs-ask-since')).not.toBeInTheDocument();
  });

  it('says it is loading until the figures arrive', async () => {
    getAskMetrics.mockReturnValue(new Promise(() => {}));
    openCost();

    expect(await screen.findByTestId('runs-ask-loading')).toHaveTextContent('Loading the Ask figures');
  });

  it('draws nothing while Ask is switched off', async () => {
    getAskMetrics.mockRejectedValue({ response: { status: 404 } });
    openCost();

    await screen.findByTestId('runs-cost-view');
    await waitFor(() => expect(screen.queryByTestId('runs-ask-loading')).not.toBeInTheDocument());
    expect(screen.queryByTestId('runs-ask-ready')).not.toBeInTheDocument();
    expect(screen.queryByTestId('runs-ask-error')).not.toBeInTheDocument();
  });

  it('says why it could not load and asks again on Retry', async () => {
    getAskMetrics.mockRejectedValueOnce({ response: { status: 500, data: { error: 'The log is unavailable' } } });
    openCost();

    expect(await screen.findByTestId('runs-ask-error')).toHaveTextContent(
      'Could not load the Ask figures (The log is unavailable)',
    );
    fireEvent.click(screen.getByTestId('runs-ask-error-retry'));

    expect(await screen.findByTestId('runs-ask-row-BEST_WEEKEND')).toBeInTheDocument();
    expect(getAskMetrics).toHaveBeenCalledTimes(2);
  });

  it('is read again by the header Refresh, and keeps the last answer when that read fails', async () => {
    openCost();
    await screen.findByTestId('runs-ask-row-BEST_WEEKEND');
    getAskMetrics.mockRejectedValue({ response: { status: 500, data: { error: 'Down' } } });

    fireEvent.click(screen.getByTestId('runs-refresh-btn'));

    expect(await screen.findByTestId('runs-ask-stale')).toHaveTextContent('Ask figures: Down');
    expect(screen.getByTestId('runs-ask-row-BEST_WEEKEND')).toBeInTheDocument();
  });

  it('is not asked for on another view', async () => {
    window.location.hash = '#manage/runs';
    render(<RunsView activeRunId={null} onActiveRunChange={noop} onActiveRunClear={noop} />);

    await waitFor(() => expect(fetchRunDay).toHaveBeenCalled());
    expect(getAskMetrics).not.toHaveBeenCalled();
  });
});
