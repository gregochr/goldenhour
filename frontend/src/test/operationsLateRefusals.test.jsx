/**
 * What becomes of a refusal that answers late on Operations: which try it belongs to, what makes it out of date, the
 * requests that are shared while out, and the Retry and re-read that go with them.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import apiClient from '../api/axiosClient.js';
import {
  clearUserSubRegionLock, deleteUser, optOutUserMarketing, updateUserEnabled,
} from '../api/userApi.js';
import { pauseJob, resumeJob } from '../api/schedulerApi.js';
import { forgetSharedWrites } from '../api/sharedWrites.js';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';
import ConfirmDialog from '../components/shared/ConfirmDialog.jsx';
import RetryError from '../components/shared/RetryError.jsx';
import { useManageCounts } from '../hooks/useManageCounts.js';
import {
  beginSchedulerWrite, keepSchedulerRefusal, schedulerRefusals,
} from '../utils/schedulerRefusals.js';
import {
  beginUserWrite, dropUserRefusalsOf, forgetUserRefusals, keepUserRefusal, userRefusals,
} from '../utils/userRefusals.js';
import { fetchRuns } from '../api/runsApi.js';
import { deferred } from './userViewKit.jsx';

vi.mock('../api/axiosClient.js', async () => (await import('./userApiMock.js')).apiClientMock());
vi.mock('../api/runsApi.js', () => ({ fetchRuns: vi.fn() }));
vi.mock('../api/waitlistApi.js', () => ({ getWaitlist: vi.fn(async () => []) }));
vi.mock('../api/forecastApi.js', () => ({ fetchLocations: vi.fn(async () => []), clearForecastDetailCache: vi.fn() }));

const settle = () => act(async () => {});

beforeEach(() => {
  vi.clearAllMocks();
  forgetSharedWrites();
  forgetUserRefusals();
  for (const verb of ['put', 'post', 'delete']) apiClient[verb].mockReturnValue(deferred().promise);
});
afterEach(() => cleanup());

describe('the requests shared while out', () => {
  it.each([
    ['a second disable of one account', () => updateUserEnabled(1, false), () => updateUserEnabled(1, false), 1],
    ['the disable of another account', () => updateUserEnabled(1, false), () => updateUserEnabled(2, false), 2],
    ['an enable while a disable is out', () => updateUserEnabled(1, false), () => updateUserEnabled(1, true), 2],
    ['a second opt out', () => optOutUserMarketing(1), () => optOutUserMarketing(1), 1],
    ['a lock clear while an opt out is out', () => optOutUserMarketing(1), () => clearUserSubRegionLock(1), 2],
    ['a second pause of one job', () => pauseJob('tide'), () => pauseJob('tide'), 1],
    ['a resume while a pause is out', () => pauseJob('tide'), () => resumeJob('tide'), 2],
    ['a delete while a disable is out', () => updateUserEnabled(1, false), () => deleteUser(1), 2],
  ])('counts %s', (_, first, second, requests) => {
    first();
    second();
    const sent = apiClient.put.mock.calls.length + apiClient.post.mock.calls.length + apiClient.delete.mock.calls.length;
    expect(sent).toBe(requests);
  });
});

describe('what is kept for the Users screen', () => {
  const refuse = (key) => keepUserRefusal(beginUserWrite(key), `${key} refused`);
  const kept = () => userRefusals().map((one) => one.key);

  it('is one for each account refused the same thing', () => {
    refuse('disable:1');
    refuse('disable:2');
    expect(kept()).toEqual(['disable:1', 'disable:2']);
  });

  it('is nothing for an older try once a newer one has been sent', () => {
    const older = beginUserWrite('limit');
    beginUserWrite('limit');
    keepUserRefusal(older, 'late');
    expect(kept()).toEqual([]);
  });

  it('loses everything about a deleted account, late answers included, and nothing else', () => {
    ['disable:1', 'picks:1', 'disable:11', 'limit', 'add:x:1'].forEach(refuse);
    const out = beginUserWrite('edit:1');

    dropUserRefusalsOf(1);
    keepUserRefusal(out, 'late');

    expect(kept()).toEqual(['disable:11', 'limit', 'add:x:1']);
  });
});

describe('signing out', () => {
  it('forgets the Scheduler\'s kept refusals too', async () => {
    keepSchedulerRefusal(beginSchedulerWrite('tide'), 'no');
    function Out() {
      const { logout } = useAuth();
      return <button type="button" onClick={logout}>out</button>;
    }
    render(<AuthProvider><Out /></AuthProvider>);

    await act(async () => { fireEvent.click(screen.getByText('out')); });

    expect(schedulerRefusals()).toEqual([]);
  });
});

describe('a count polled twice over', () => {
  it('keeps the newer answer when the older one lands after it', async () => {
    const older = deferred();
    fetchRuns.mockReturnValueOnce(older.promise).mockResolvedValue({ runningCount: 0 });
    vi.useFakeTimers();
    try {
      let shown;
      const rootRef = { current: null };
      function Probe() {
        shown = useManageCounts({ activeTab: 'users', initialTab: 'users', rootRef }).counts.runs;
        return null;
      }
      render(<Probe />);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(fetchRuns).toHaveBeenCalledTimes(2);
      await act(async () => { older.resolve({ runningCount: 2 }); });
      expect(shown).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Retry', () => {
  const box = (onRetry, message = 'Failed to load the day') => (
    <div id="within"><RetryError message={message} onRetry={onRetry} testId="e" within="#within" landOn="h2" /></div>
  );

  it('is busy while out, sends once however often it is pressed, and says when it fails again', async () => {
    const out = deferred();
    const onRetry = vi.fn(() => out.promise);
    render(box(onRetry));
    const retry = screen.getByRole('button', { name: 'Retry' });

    fireEvent.click(retry);
    fireEvent.click(retry);

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('e').parentElement).toHaveAttribute('aria-busy', 'true');
    await act(async () => { out.resolve(); });
    expect(screen.getByTestId('e').parentElement).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load the day. Tried again: still failing.');
  });

  it('starts clean at the next failure after one that succeeded', async () => {
    const onRetry = vi.fn(async () => {});
    const view = render(box(onRetry));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await settle();
    view.rerender(box(onRetry, ''));
    view.rerender(box(onRetry, "Couldn't load users."));
    expect(screen.getByRole('alert')).not.toHaveTextContent('still failing');
  });
});

describe('a confirmation whose write is out', () => {
  it.each([[true, 0], [false, 1]])('holds Cancel (busy %s)', (busy, times) => {
    const onCancel = vi.fn();
    render(<ConfirmDialog title="Sure?" message="m" confirmLabel="Yes" busy={busy} onConfirm={vi.fn()} onCancel={onCancel} />);
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(times);
    expect(cancel.getAttribute('aria-disabled')).toBe(busy ? 'true' : null);
  });
});
