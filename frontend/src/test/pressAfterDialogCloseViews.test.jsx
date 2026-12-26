import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, fireEvent, act } from '@testing-library/react';
import RunsView from '../components/runs/RunsView.jsx';
import SchedulerView from '../components/SchedulerView.jsx';
import ModelSelectionView from '../components/ModelSelectionView.jsx';
import useSchedulerDay from '../hooks/useSchedulerDay.js';
import useHashSelection from '../hooks/useHashSelection.js';
import { fetchRuns, fetchRunDay } from '../api/runsApi.js';
import { fetchSchedulerJobs, fetchSchedulerDay } from '../api/schedulerApi.js';
import { getAvailableModels } from '../api/modelsApi';
import { dayResponse, dayRow } from './runsDayFixtures.js';
import { runsPage } from './runsFixtures.js';
import {
  installAddressBrowser, uninstallAddressBrowser, openDialog, pressAfterClose, pass,
} from './addressBrowser.js';

// The presses that rewrite the current entry instead of adding one (a view, a filter, a day, a model tab): written
// while the engine is still taking a closed dialog's entry off, they land on the entry being left.

vi.mock('../api/runsApi.js');
vi.mock('../api/schedulerApi.js');
vi.mock('../api/modelsApi');
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ isAdmin: true, role: 'ADMIN' }) }));

let browser;

/** Renders at `hash`, lets the first reads land, opens a dialog over it, then presses with its close in flight. */
async function pressedInFlight(hash, view, press) {
  act(() => { window.location.hash = hash; });
  await pass(0);
  const shown = view();
  await pass(50);
  const dialog = await openDialog();
  await pressAfterClose(browser, dialog, 1, press);
  return shown;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-02T15:00:00Z') });
  vi.clearAllMocks();
  window.localStorage.clear();
  fetchRuns.mockResolvedValue(runsPage([]));
  fetchRunDay.mockResolvedValue(dayResponse([dayRow()]));
  fetchSchedulerJobs.mockResolvedValue([]);
  fetchSchedulerDay.mockResolvedValue(null);
  getAvailableModels.mockResolvedValue({
    available: ['HAIKU'], configs: {}, tokenRates: {}, gbpPerUsd: 0.78, costProfiles: {},
  });
  browser = installAddressBrowser({ navigation: true });
});

afterEach(() => {
  uninstallAddressBrowser();
  vi.useRealTimers();
});

describe('a press that rewrites the entry, straight after a dialog closes', () => {
  it('keeps a Runs view tab', async () => {
    await pressedInFlight('#manage/runs', () => render(<RunsView />),
      () => fireEvent.click(screen.getByTestId('runs-view-tab-cost')));

    expect(window.location.hash).toBe('#manage/runs?view=cost');
  });

  it('keeps a Runs day filter', async () => {
    await pressedInFlight('#manage/runs', () => render(<RunsView />),
      () => fireEvent.click(screen.getByTestId('runs-chip-attention')));

    expect(window.location.hash).toBe('#manage/runs?filter=attention');
  });

  it('keeps a Runs previous-day press', async () => {
    await pressedInFlight('#manage/runs', () => render(<RunsView />),
      () => fireEvent.click(screen.getByTestId('runs-day-prev')));

    expect(window.location.hash).toBe('#manage/runs?date=2026-11-01');
  });

  it('keeps a Scheduler tab', async () => {
    await pressedInFlight('#manage/scheduler', () => render(<SchedulerView />),
      () => fireEvent.click(screen.getByTestId('scheduler-tab-all')));

    expect(window.location.hash).toBe('#manage/scheduler?view=all');
  });

  it('keeps a Scheduler day step', async () => {
    let hook;

    await pressedInFlight('#manage/scheduler', () => {
      hook = renderHook(() => useSchedulerDay({ current: null }));
    }, () => hook.result.current.goPrev());

    expect(window.location.hash).toBe('#manage/scheduler?date=2026-11-01');
  });

  it('never writes a held Runs filter onto the place a later press goes to', async () => {
    let other;

    await pressedInFlight('#manage/runs', () => {
      render(<RunsView />);
      other = renderHook(() => useHashSelection('users'));
    }, () => {
      fireEvent.click(screen.getByTestId('runs-view-tab-cost'));
      act(() => other.result.current.select(2));
    });

    expect(window.location.hash).toBe('#manage/users/2');
    expect(browser.entries.map((entry) => entry.hash)).not.toContain('#manage/runs?view=cost');
  });

  it('keeps a model tab', async () => {
    await pressedInFlight('#manage/models', () => render(<ModelSelectionView />),
      () => fireEvent.click(screen.getByTestId('config-tab-BATCH_FAR_TERM')));

    expect(window.location.hash).toBe('#manage/models/BATCH_FAR_TERM');
  });
});
