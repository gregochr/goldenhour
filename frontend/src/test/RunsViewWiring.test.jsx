import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import PropTypes from 'prop-types';
import {
  chooseAndStart, noop, openRun, renderView, restoreRunsView, seedRunsView, tick,
} from './runsViewHarness.jsx';
import RunsView from '../components/runs/RunsView.jsx';
import RunsHeader from '../components/runs/RunsHeader.jsx';
import { cycleDetail, jobDetail, runsPage } from './runsFixtures.js';
import { dayResponse, pastDayResponse } from './runsDayFixtures.js';
import { costResponse } from './runsCostTimingFixtures.js';
import {
  fetchRuns, fetchJobRun, fetchRunDay, fetchRunCost, fetchRunTiming,
} from '../api/runsApi.js';
import { fetchPipelineRunDetail } from '../api/pipelineRunApi.js';
import { submitScheduledBatch } from '../api/batchApi';
import { enrichBortle } from '../api/auroraApi';
import { runBriefing } from '../api/briefingApi.js';
import { subscribeToRunProgress } from '../api/runProgressApi';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import { NO_FAILURES, TWO_FAILURES, completeEvent, createFeeds } from './runProgressFixtures.js';

// What the Runs view's wiring does between its hooks and shell: what a start sends and in what order, where focus goes,
// the live progress panel's one mount, the address, late answers and what each selection shows.

beforeEach(() => {
  seedRunsView();
  fetchRunCost.mockReturnValue(new Promise(() => {}));
  fetchRunTiming.mockReturnValue(new Promise(() => {}));
});
afterEach(restoreRunsView);

/** A promise and the calls that settle it, for an answer that arrives late. */
function later() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Moves the address the way a link does, or the Back and Forward buttons. */
async function go(hash, event = 'hashchange') {
  await act(async () => {
    window.history.replaceState(window.history.state, '', hash);
    window.dispatchEvent(new (event === 'popstate' ? PopStateEvent : HashChangeEvent)(event));
  });
}

/** The view as ManageView holds it: the followed run is state, and Dismiss or an auto-clear empties it. */
function Host({ first, onChange = noop }) {
  const [activeRunId, setActiveRunId] = useState(first);
  return (
    <RunsView
      activeRunId={activeRunId}
      onActiveRunChange={(id) => { onChange(id); setActiveRunId(id); }}
      onActiveRunClear={() => setActiveRunId(null)}
    />
  );
}

Host.propTypes = { first: PropTypes.number, onChange: PropTypes.func };

const panelName = () => screen.getByTestId('runs-split-panel').getAttribute('aria-label');
const closePanel = () => fireEvent.click(screen.getByTestId('job-run-panel-close'));
const progress = () => screen.queryAllByTestId('run-progress-panel');

describe('Runs: one press, one request', () => {
  beforeEach(() => {
    window.location.hash = '#manage/runs/start';
    submitScheduledBatch.mockReturnValue(new Promise(() => {}));
  });

  it('a double press sends one batch', async () => {
    renderView();
    const submit = await screen.findByTestId('start-run-submit');
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(submitScheduledBatch).toHaveBeenCalledTimes(1);
  });

  it('Enter held down sends one batch', async () => {
    const user = userEvent.setup();
    renderView();
    (await screen.findByTestId('start-run-submit')).focus();
    await user.keyboard('{Enter>4/}');
    expect(submitScheduledBatch).toHaveBeenCalledTimes(1);
  });
});

describe('Runs: what follows a start', () => {
  beforeEach(() => {
    window.location.hash = '#manage/runs/start';
  });

  it('hands the run over, then reloads the head and the day, then opens the run', async () => {
    enrichBortle.mockResolvedValue({ jobRunId: 77 });
    const calls = [];
    renderView({ onActiveRunChange: (id) => calls.push(['active', id, window.location.hash]) });
    await screen.findByTestId('runs-day-row-cycle-412');
    fetchRuns.mockImplementation(() => { calls.push(['head']); return Promise.resolve(runsPage([])); });
    fetchRunDay.mockImplementation(() => { calls.push(['day']); return Promise.resolve(dayResponse([])); });
    fetchJobRun.mockImplementation(() => { calls.push(['job']); return Promise.resolve(jobDetail({ id: 77 })); });

    await chooseAndStart('light-pollution');

    expect(calls.map((c) => c[0])).toEqual(['active', 'head', 'day', 'job']);
    expect(calls[0]).toEqual(['active', 77, '#manage/runs/start']);
    expect(window.location.hash).toBe('#manage/runs/job/77');
  });

  it.each([
    ['refused as busy', { response: { status: 409 } }],
    ['failed', { response: { status: 500 } }],
  ])('a start %s leaves the panel open and asks for nothing more', async (_label, error) => {
    enrichBortle.mockRejectedValue(error);
    const onActiveRunChange = vi.fn();
    renderView({ onActiveRunChange });
    await screen.findByTestId('runs-day-row-cycle-412');
    const heads = fetchRuns.mock.calls.length;
    const days = fetchRunDay.mock.calls.length;

    await chooseAndStart('light-pollution');

    expect(screen.getByTestId('start-run-panel-title')).toBeInTheDocument();
    expect(fetchRuns).toHaveBeenCalledTimes(heads);
    expect(fetchRunDay).toHaveBeenCalledTimes(days);
    expect(onActiveRunChange).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#manage/runs/start');
  });

  it('a late answer reloads the view that was up when Start was pressed, and closes the panel', async () => {
    const run = later();
    runBriefing.mockReturnValue(run.promise);
    renderView();
    await screen.findByTestId('runs-day-row-cycle-412');
    await chooseAndStart('briefing');
    fireEvent.click(screen.getByTestId('runs-view-tab-cost'));
    const days = fetchRunDay.mock.calls.length;
    const costs = fetchRunCost.mock.calls.length;

    await act(async () => { run.resolve({ status: 'Briefing refreshed.' }); });

    expect(fetchRunDay).toHaveBeenCalledTimes(days + 1);
    expect(fetchRunCost).toHaveBeenCalledTimes(costs);
    expect(window.location.hash).toBe('#manage/runs?view=cost');
  });

  it('the same line again restarts the toast', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    runBriefing.mockResolvedValue({ status: 'Briefing refreshed.' });
    renderView();
    await chooseAndStart('briefing');
    await act(async () => { vi.advanceTimersByTime(4000); });
    fireEvent.click(screen.getByTestId('start-run-btn'));
    await chooseAndStart('briefing');
    await act(async () => { vi.advanceTimersByTime(4000); });
    expect(screen.getByTestId('sub-region-toast')).toHaveTextContent('Briefing refreshed.');
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(screen.queryByTestId('sub-region-toast')).toBeNull();
    vi.useRealTimers();
  });
});

describe('Runs: where focus goes', () => {
  it('after Cancel, to Start a run', async () => {
    renderView();
    fireEvent.click(await screen.findByTestId('start-run-btn'));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('start-run-btn')).toHaveFocus());
  });

  it('after closing a panel opened from its address, to Start a run', async () => {
    window.location.hash = '#manage/runs/start';
    renderView();
    fireEvent.click(await screen.findByTestId('start-run-panel-close'));
    expect(screen.getByTestId('start-run-btn')).toHaveFocus();
  });

  it('leaves focus the reader has put elsewhere', async () => {
    renderView();
    fireEvent.click(await screen.findByTestId('start-run-btn'));
    const refresh = screen.getByTestId('runs-refresh-btn');
    refresh.focus();
    await go('#manage/runs');
    expect(screen.queryByTestId('start-run-panel-title')).toBeNull();
    expect(refresh).toHaveFocus();
  });

  it('after closing a run\'s panel, not to Start a run', async () => {
    renderView();
    await openRun('job-9001');
    await screen.findByTestId('job-run-panel');
    closePanel();
    await waitFor(() => expect(screen.getByTestId('runs-row-job-9001')).toHaveFocus());
  });

  /** Plays a finished run into the progress panel. */
  async function finish(tasks) {
    const feed = createFeeds();
    subscribeToRunProgress.mockImplementation(feed.subscribe);
    render(<Host first={77} />);
    await screen.findByTestId('run-progress-panel');
    await act(async () => {
      tasks.forEach((t) => feed.feeds[77].onTask(t));
      feed.feeds[77].onComplete(completeEvent(77, tasks));
    });
  }

  it('after Dismiss, to the Runs heading', async () => {
    await finish(TWO_FAILURES);
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss run progress' }));
    expect(progress()).toHaveLength(0);
    expect(screen.getByTestId('runs-heading')).toHaveFocus();
  });

  it('stays put when a clean run clears itself', async () => {
    await finish(NO_FAILURES);
    expect(progress()).toHaveLength(0);
    expect(document.body).toHaveFocus();
  });

  it('after a batch whose cycle had not loaded, to the batch row once it has', async () => {
    const cycle = later();
    fetchPipelineRunDetail.mockReturnValue(cycle.promise);
    window.location.hash = '#manage/runs/cycle/412/job/9876';
    renderView();
    await screen.findByTestId('job-run-panel');
    await go('#manage/runs/cycle/412');
    await act(async () => { cycle.resolve(cycleDetail()); });
    expect(await screen.findByTestId('pipeline-batch-row-7')).toHaveFocus();

    screen.getByTestId('runs-refresh-btn').focus();
    fetchPipelineRunDetail.mockResolvedValue(cycleDetail({ costMicroDollars: 1 }));
    await tick();
    expect(screen.getByTestId('runs-refresh-btn')).toHaveFocus();
  });

  it('after a batch, not to a row when another cycle opens', async () => {
    window.location.hash = '#manage/runs/cycle/412/job/9876';
    renderView();
    await screen.findByTestId('job-run-panel');
    await go('#manage/runs/cycle/413');
    await screen.findByTestId('pipeline-batch-row-7');
    expect(screen.getByTestId('pipeline-batch-row-7')).not.toHaveFocus();
  });

  it('from a cycle into its batch, to the new title', async () => {
    window.location.hash = '#manage/runs/cycle/412';
    renderView();
    fireEvent.click(await screen.findByTestId('pipeline-batch-row-7'));
    expect(await screen.findByTestId('job-run-panel-title')).toHaveFocus();
  });
});

describe('Runs: what each selection shows', () => {
  it.each([
    ['job', '#manage/runs/job/9001', '#manage/runs/job/4444', 'job-run-panel-title'],
    ['cycle', '#manage/runs/cycle/412', '#manage/runs/cycle/413', 'cycle-panel-title'],
  ])('draws a panel of its own for another %s', async (_kind, first, second, title) => {
    window.location.hash = first;
    renderView();
    const node = await screen.findByTestId(title);
    await go(second);
    expect(await screen.findByTestId(title)).not.toBe(node);
  });

  it.each([
    ['#manage/runs/start', 'Start a run', null],
    ['#manage/runs/job/9001', 'Job run 9001', 'job-9001'],
    ['#manage/runs/cycle/412', 'Cycle #412', 'cycle-412'],
    ['#manage/runs/cycle/412/job/9001', 'Job run 9001', 'cycle-412'],
  ])('%s names the panel %s and marks its row', async (hash, label, row) => {
    window.location.hash = hash;
    renderView();
    await screen.findByTestId('runs-day-row-job-9001');
    expect(panelName()).toBe(label);
    const marked = [...document.querySelectorAll('[data-testid^="runs-day-row-"][aria-current="true"]')];
    expect(marked.map((node) => node.dataset.testid)).toEqual(row ? [`runs-day-row-${row}`] : []);
  });

  it('draws no panel for the bare tab', async () => {
    renderView();
    await screen.findByTestId('runs-day-row-job-9001');
    expect(screen.queryByTestId('runs-split-panel')).toBeNull();
    expect(screen.getByTestId('runs-split-list')).not.toHaveAttribute('inert');
  });

  it('gives the running strip the cycle\'s name from the day', async () => {
    fetchRuns.mockResolvedValue(runsPage([], { runningCount: 1, liveCycleId: 412 }));
    renderView();
    await screen.findByTestId('runs-day-row-cycle-412');
    fireEvent.click(await screen.findByRole('button', { name: /Open/ }));
    expect(window.location.hash).toBe('#manage/runs/cycle/412');
  });
});

describe('Runs: the live progress panel', () => {
  it('keeps one node and one stream as panels open and close and views change, wide', async () => {
    renderView({ activeRunId: 77 });
    const [node] = await screen.findAllByTestId('run-progress-panel');
    await openRun('job-9001');
    await screen.findByTestId('job-run-panel');
    closePanel();
    fireEvent.click(screen.getByTestId('runs-view-tab-cost'));
    fireEvent.click(screen.getByTestId('start-run-btn'));
    expect(progress()).toEqual([node]);
    expect(subscribeToRunProgress).toHaveBeenCalledTimes(1);
  });

  it('keeps its node below 1000px while another run\'s panel opens', async () => {
    useIsSplitLayout.mockReturnValue(false);
    renderView({ activeRunId: 77 });
    const [node] = await screen.findAllByTestId('run-progress-panel');
    await openRun('job-9001');
    await screen.findByTestId('job-run-panel');
    expect(progress()).toEqual([node]);
    expect(subscribeToRunProgress).toHaveBeenCalledTimes(1);
  });

  it('moves into its run\'s panel once that has loaded, and back when the window widens', async () => {
    useIsSplitLayout.mockReturnValue(false);
    const run = later();
    fetchJobRun.mockReturnValue(run.promise);
    window.location.hash = '#manage/runs/job/77';
    const view = renderView({ activeRunId: 77 });
    await screen.findByTestId('job-run-panel-title');
    expect(progress()).toHaveLength(0);
    await act(async () => { run.resolve(jobDetail({ id: 77 })); });
    expect(screen.getByTestId('job-run-progress-note')).toContainElement(progress()[0]);
    expect(progress()).toHaveLength(1);

    useIsSplitLayout.mockReturnValue(true);
    view.rerender(<RunsView activeRunId={77} onActiveRunChange={noop} onActiveRunClear={noop} />);
    expect(screen.getByTestId('runs-list-pane')).toContainElement(progress()[0]);
    expect(progress()).toHaveLength(1);
  });

  it('keeps its stream and its rows while it moves, a panel still loading included', async () => {
    const feed = createFeeds();
    subscribeToRunProgress.mockImplementation(feed.subscribe);
    const run = later();
    fetchJobRun.mockReturnValue(run.promise);
    const view = renderView({ activeRunId: 77 });
    await screen.findByTestId('run-progress-panel');
    await act(async () => { TWO_FAILURES.forEach((t) => feed.feeds[77].onTask(t)); });
    const rows = screen.getByTestId('run-progress-panel').textContent;
    const cross = (split) => {
      useIsSplitLayout.mockReturnValue(split);
      view.rerender(<RunsView activeRunId={77} onActiveRunChange={noop} onActiveRunClear={noop} />);
    };

    cross(false);
    await go('#manage/runs/job/77');
    await act(async () => { run.resolve(jobDetail({ id: 77 })); });
    expect(screen.getByTestId('job-run-progress-note')).toContainElement(progress()[0]);
    cross(true);
    expect(screen.getByTestId('runs-list-pane')).toContainElement(progress()[0]);

    expect(progress()[0].textContent).toBe(rows);
    expect(feed.subscriptions).toEqual([77]);
  });

  it('keeps the Updated line\'s space, unseen, while a view loads', () => {
    const header = (updatedAt) => (
      <RunsHeader headingRef={{ current: null }} updatedAt={updatedAt} onRefresh={noop} onStart={noop} />
    );
    const { rerender } = render(header(new Date('2026-11-01T09:00:00Z')));
    const line = screen.getByTestId('runs-updated');
    rerender(header(null));
    expect(screen.queryByTestId('runs-updated')).toBeNull();
    expect(line).toBeInTheDocument();
    expect(line).toHaveClass('invisible');
    rerender(header(new Date('2026-11-01T09:05:00Z')));
    expect(line).not.toHaveClass('invisible');
    expect(line).toHaveTextContent('Updated 09:05');
  });

  it.each([
    ['below 1000px, to the panel\'s title', false, 'job-run-panel-title'],
    ['at 1000px and up, to the Runs heading', true, 'runs-heading'],
  ])('moves focus after Dismiss %s', async (_label, split, target) => {
    useIsSplitLayout.mockReturnValue(split);
    const feed = createFeeds();
    subscribeToRunProgress.mockImplementation(feed.subscribe);
    fetchJobRun.mockResolvedValue(jobDetail({ id: 77 }));
    window.location.hash = '#manage/runs/job/77';
    render(<Host first={77} />);
    await screen.findByTestId('job-run-progress-note');
    await act(async () => { feed.feeds[77].onComplete(completeEvent(77, TWO_FAILURES)); });
    const dismiss = screen.getByRole('button', { name: 'Dismiss run progress' });
    dismiss.focus();
    await act(async () => fireEvent.click(dismiss));
    expect(screen.getByTestId(target)).toHaveFocus();
  });

  it.each([['failed to load', 500], ['is unknown to the server', 404]])(
    'stays on the list while its run %s', async (_label, status) => {
      useIsSplitLayout.mockReturnValue(false);
      fetchJobRun.mockRejectedValue({ response: { status } });
      window.location.hash = '#manage/runs/job/77';
      renderView({ activeRunId: 77 });
      await screen.findByTestId('run-progress-panel');
      await waitFor(() => expect(fetchJobRun).toHaveBeenCalled());
      await act(async () => {});
      expect(screen.getByTestId('runs-list-pane')).toContainElement(progress()[0]);
    },
  );

  it('is replaced, with a stream of its own, for another run', async () => {
    const view = renderView({ activeRunId: 77 });
    const [node] = await screen.findAllByTestId('run-progress-panel');
    view.rerender(<RunsView activeRunId={78} onActiveRunChange={noop} onActiveRunClear={noop} />);
    expect(progress()).toHaveLength(1);
    expect(progress()[0]).not.toBe(node);
    expect(subscribeToRunProgress.mock.calls.map((c) => c[0])).toEqual([77, 78]);
  });

  it('reloads the head and the view when the run completes', async () => {
    const feed = createFeeds();
    subscribeToRunProgress.mockImplementation(feed.subscribe);
    renderView({ activeRunId: 77 });
    await screen.findByTestId('runs-day-row-job-9001');
    const heads = fetchRuns.mock.calls.length;
    const days = fetchRunDay.mock.calls.length;
    await act(async () => { feed.feeds[77].onComplete(completeEvent(77, TWO_FAILURES)); });
    expect(fetchRuns).toHaveBeenCalledTimes(heads + 1);
    expect(fetchRunDay).toHaveBeenCalledTimes(days + 1);
  });
});

describe('Runs: the address and the view', () => {
  it.each([['popstate'], ['hashchange']])('re-reads the view on %s', async (event) => {
    renderView();
    await screen.findByTestId('runs-day-row-job-9001');
    await go('#manage/runs?view=cost', event);
    expect(screen.getByTestId('runs-view-tab-cost')).toHaveAttribute('aria-selected', 'true');
    expect(fetchRunCost).toHaveBeenCalledTimes(1);
  });

  it('keeps its view when the address is another panel\'s, and closes the run panel', async () => {
    window.location.hash = '#manage/runs/job/9001?view=cost';
    renderView();
    await screen.findByTestId('job-run-panel');
    await go('#manage/users?view=timing');
    expect(screen.queryByTestId('runs-split-panel')).toBeNull();
    expect(screen.getByTestId('runs-view-tab-cost')).toHaveAttribute('aria-selected', 'true');
    expect(fetchRunTiming).not.toHaveBeenCalled();
  });

  it('keeps everything for a hash outside Operations', async () => {
    window.location.hash = '#manage/runs/job/9001';
    renderView();
    await screen.findByTestId('job-run-panel');
    await go('#map');
    expect(panelName()).toBe('Job run 9001');
  });

  it('fetches only the view on screen, with that view\'s own range', async () => {
    window.location.hash = '#manage/runs?view=timing&range=14&type=BRIEFING&measure=ready';
    renderView();
    await waitFor(() => expect(fetchRunTiming).toHaveBeenCalledTimes(1));
    // 14 days is not offered here, so 60 is shown and written; a type that is no cycle measures its own run.
    expect(fetchRunTiming.mock.calls[0]).toEqual([{ type: 'BRIEFING', days: 60, measure: 'cycle' }]);
    expect(window.location.hash).toBe('#manage/runs?view=timing&range=60&type=BRIEFING&measure=ready');
    expect(fetchRunCost).not.toHaveBeenCalled();
    expect(fetchRunDay).not.toHaveBeenCalled();
  });

  it.each([['cost', fetchRunCost], ['timing', fetchRunTiming]])(
    'Refresh on %s reloads the head and that view alone', async (name, fetchView) => {
      window.location.hash = `#manage/runs?view=${name}`;
      fetchView.mockResolvedValue(null);
      renderView();
      await waitFor(() => expect(fetchView).toHaveBeenCalledTimes(1));
      await act(async () => {});
      const heads = fetchRuns.mock.calls.length;
      await act(async () => { fireEvent.click(screen.getByTestId('runs-refresh-btn')); });
      expect(fetchView).toHaveBeenCalledTimes(2);
      expect(fetchRuns).toHaveBeenCalledTimes(heads + 1);
      expect(fetchRunDay).not.toHaveBeenCalled();
    },
  );

  it('clears the other view\'s parameters on a change of view', async () => {
    window.location.hash = '#manage/runs?view=cost&range=90&type=BRIEFING';
    renderView();
    fireEvent.click(await screen.findByTestId('runs-view-tab-timing'));
    expect(window.location.hash).toBe('#manage/runs?view=timing');
  });

  it('claims no minute\'s refresh on a past day or on another view', async () => {
    window.location.hash = '#manage/runs?view=day&date=2026-11-01';
    fetchRunDay.mockResolvedValue(pastDayResponse([]));
    renderView();
    expect(await screen.findByTestId('runs-updated')).not.toHaveTextContent('refreshes every minute');
    fireEvent.click(screen.getByTestId('runs-view-tab-cost'));
    expect(screen.queryByTestId('runs-updated')).toBeNull();
  });

  it('shows the live head\'s error once, and the day\'s own instead on the day view', async () => {
    fetchRuns.mockRejectedValue(new Error('head down'));
    fetchRunDay.mockRejectedValue(new Error('day down'));
    renderView();
    await screen.findByText(/day down/);
    expect(screen.queryByTestId('runs-error')).toBeNull();
    fireEvent.click(screen.getByTestId('runs-view-tab-cost'));
    expect(screen.getByTestId('runs-error')).toHaveTextContent('head down');
  });
});

describe('Runs: what the address and the header follow', () => {
  const jobRow = () => screen.queryByTestId('runs-day-row-job-9001');

  it('follows a link that differs only in the filter', async () => {
    renderView();
    await screen.findByTestId('runs-day-row-job-9001');
    await go('#manage/runs?filter=cycles');
    expect(jobRow()).toBeNull();
  });

  it('shows every run of a day opened from Cost, whatever chip was on', async () => {
    window.location.hash = '#manage/runs?view=cost&filter=cycles';
    fetchRunCost.mockResolvedValue(costResponse());
    renderView();
    fireEvent.click(await screen.findByTestId('runs-cost-day-2026-10-29'));
    expect(await screen.findByTestId('runs-day-row-job-9001')).toBeInTheDocument();
  });

  it('asks Timing for the Afternoon refresh when the address names a list of types', async () => {
    window.location.hash = '#manage/runs?view=timing&type=OVERNIGHT,EVENING';
    renderView();
    await waitFor(() => expect(fetchRunTiming).toHaveBeenCalledTimes(1));
    expect(fetchRunTiming.mock.calls[0][0].type).toBe('AFTERNOON');
  });

  it.each([['job/9001/x'], ['job/9001x']])('opens nothing for %s', async (path) => {
    window.location.hash = `#manage/runs/${path}`;
    renderView();
    await screen.findByTestId('runs-day-row-job-9001');
    expect(screen.queryByTestId('runs-split-panel')).toBeNull();
  });

  it('says when Timing itself loaded, not Cost', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-02T10:00:00Z') });
    window.location.hash = '#manage/runs?view=cost';
    fetchRunCost.mockResolvedValue(null);
    fetchRunTiming.mockResolvedValue(null);
    renderView();
    expect(await screen.findByTestId('runs-updated')).toHaveTextContent('10:00');
    vi.setSystemTime(new Date('2026-11-02T11:00:00Z'));
    fireEvent.click(screen.getByTestId('runs-view-tab-timing'));
    await waitFor(() => expect(screen.getByTestId('runs-updated')).toHaveTextContent('11:00'));
    vi.useRealTimers();
  });

  it('adds no history entry in leaving an unknown run', async () => {
    window.location.hash = '#manage/runs/job/999999';
    const entries = window.history.length;
    fetchJobRun.mockRejectedValue({ response: { status: 404 } });
    renderView();
    await waitFor(() => expect(window.location.hash).toBe('#manage/runs'));
    expect(window.history.length).toBe(entries);
  });
});

describe('Runs: a late answer for a run the reader has left', () => {
  it('does not land over the run now open', async () => {
    const old = later();
    fetchJobRun.mockImplementation((id) => (id === 9001
      ? old.promise : Promise.resolve(jobDetail({ id }, { name: 'The second run' }))));
    window.location.hash = '#manage/runs/job/9001';
    renderView();
    await go('#manage/runs/job/4444');
    await act(async () => { old.resolve(jobDetail({ id: 9001 }, { name: 'The first run' })); });
    expect(screen.getByTestId('job-run-panel-title')).toHaveTextContent('The second run');
  });
});

describe('Runs: the live count', () => {
  it('is not reported again for a new callback alone', async () => {
    fetchRuns.mockResolvedValue(runsPage([], { runningCount: 2 }));
    const first = vi.fn();
    const second = vi.fn();
    const view = renderView({ onLiveCountChange: first });
    await waitFor(() => expect(first).toHaveBeenCalledWith(2));
    await act(async () => {});
    const calls = first.mock.calls.length;
    view.rerender(<RunsView activeRunId={null} onActiveRunChange={noop} onActiveRunClear={noop} onLiveCountChange={second} />);
    expect(second).not.toHaveBeenCalled();
    expect(first).toHaveBeenCalledTimes(calls);
  });
});
