import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, fireEvent, act, waitFor } from '@testing-library/react';
import { renderView, restoreRunsView, seedRunsView } from './runsViewHarness.jsx';
import { fetchRuns, fetchRunDay, fetchRunWeatherCalls, fetchRunTiming } from '../api/runsApi.js';
import { weatherResponse } from './runsWeatherFixtures.js';

// The Weather calls tab as the Runs view wires it: the address, the body, Refresh and "Updated".

beforeEach(() => {
  seedRunsView();
  fetchRunWeatherCalls.mockResolvedValue(weatherResponse());
});
afterEach(() => {
  vi.useRealTimers();
  restoreRunsView();
});

describe('Runs: the Weather calls tab', () => {
  it('opens from its tab, draws the body and writes the address', async () => {
    renderView();
    await screen.findByTestId('runs-day-row-job-9001');
    fireEvent.click(screen.getByRole('tab', { name: 'Weather calls' }));
    expect(await screen.findByTestId('runs-weather-stats')).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/runs?view=weather');
    expect(fetchRunWeatherCalls).toHaveBeenCalledWith(30);
    expect(fetchRunTiming).not.toHaveBeenCalled();
    expect(screen.queryByTestId('runs-timing-view')).toBeNull();
  });

  it.each([['14', 14], ['60', 60]])('takes a range of %s days from the address', async (raw, days) => {
    window.location.hash = `#manage/runs?view=weather&range=${raw}`;
    renderView();
    await screen.findByTestId('runs-weather-stats');
    expect(fetchRunWeatherCalls).toHaveBeenCalledWith(days);
    expect(fetchRunDay).not.toHaveBeenCalled();
  });

  it('rewrites a range the view does not offer to the one shown', async () => {
    window.location.hash = '#manage/runs?view=weather&range=120';
    renderView();
    await screen.findByTestId('runs-weather-stats');
    expect(fetchRunWeatherCalls).toHaveBeenCalledWith(30);
    expect(window.location.hash).toBe('#manage/runs?view=weather&range=30');
  });

  it('writes a picked range to the address and asks for it', async () => {
    window.location.hash = '#manage/runs?view=weather';
    renderView();
    fireEvent.click(await screen.findByTestId('runs-weather-range-14'));
    await waitFor(() => expect(fetchRunWeatherCalls).toHaveBeenLastCalledWith(14));
    expect(window.location.hash).toBe('#manage/runs?view=weather&range=14');
  });

  it('Refresh reloads the head and this view alone, and "Updated" follows it', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T10:00:00Z') });
    window.location.hash = '#manage/runs?view=weather';
    renderView();
    await screen.findByTestId('runs-weather-stats');
    expect(screen.getByTestId('runs-updated')).toHaveTextContent('10:00');
    expect(screen.getByTestId('runs-updated')).not.toHaveTextContent('refreshes every minute');
    const heads = fetchRuns.mock.calls.length;
    vi.setSystemTime(new Date('2026-12-29T10:05:00Z'));
    await act(async () => { fireEvent.click(screen.getByTestId('runs-refresh-btn')); });
    expect(fetchRunWeatherCalls).toHaveBeenCalledTimes(2);
    expect(fetchRuns).toHaveBeenCalledTimes(heads + 1);
    expect(fetchRunDay).not.toHaveBeenCalled();
    expect(screen.getByTestId('runs-updated')).toHaveTextContent('10:05');
  });
});
