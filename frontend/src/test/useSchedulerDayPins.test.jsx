import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import useSchedulerDay, { OUTSIDE_WINDOW_NOTE } from '../hooks/useSchedulerDay.js';
import { dayData } from './schedulerDayFixtures.js';
import { deferred, elapse, goToHash, resetVisibility, setVisibility, settle } from './schedulerPinsHarness.js';

vi.mock('../api/schedulerApi', async () => (await import('./schedulerPinsHarness.js')).schedulerApiMock());

import { fetchSchedulerDay } from '../api/schedulerApi';

// The Day hook's own behaviour, pinned before it was tidied: what it returns, when it asks, and in what order.

const NOON = '2026-11-03T12:00:00Z';
const BARE = '#manage/scheduler?view=day';

/** The served day for {@code date}, as the server would answer at {@code now}. */
function served(date, today, now) {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return dayData({
    date, isToday: date === today, now, dayStart: `${date}T00:00:00Z`, dayEnd: `${next}T00:00:00Z`,
  });
}

/** Answers every request with the day asked for, at the fake clock's "now" (today when asked for none). */
function answerByClock() {
  fetchSchedulerDay.mockImplementation(async (requested) => {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    return served(requested ?? today, today, now);
  });
}

const rootRef = { current: null };

async function mountHook(options = {}) {
  const hook = renderHook(() => useSchedulerDay(rootRef), options);
  await settle();
  return hook;
}

const asked = () => fetchSchedulerDay.mock.calls.map((call) => call[0]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOON));
  window.history.replaceState(null, '', BARE);
  rootRef.current = null;
  answerByClock();
});

afterEach(() => {
  cleanup();
  resetVisibility();
  vi.useRealTimers();
});

describe('what the day hook returns', () => {
  it('returns exactly these keys, with no data before the first answer', async () => {
    const pending = deferred();
    fetchSchedulerDay.mockReturnValue(pending.promise);
    const { result } = await mountHook();
    expect(Object.keys(result.current)).toEqual([
      'date', 'today', 'isToday', 'nowMs', 'data', 'loading', 'error', 'notice', 'canPrev', 'canNext',
      'goPrev', 'goNext', 'goToday', 'reload',
    ]);
    expect(result.current).toMatchObject({
      date: '2026-11-03', today: '2026-11-03', isToday: true, data: null, loading: true, error: null,
      notice: null, canPrev: true, canNext: true,
    });
  });

  it('gives the answer and stops loading', async () => {
    const { result } = await mountHook();
    expect(result.current.data.date).toBe('2026-11-03');
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it.each([
    ['says it is today but is another date', { date: '2026-11-02' }],
    ['is this date but says it is not today', { isToday: false }],
  ])('does not show a follower a day that %s', async (_name, overrides) => {
    fetchSchedulerDay.mockResolvedValue({ ...served('2026-11-03', '2026-11-03', NOON), ...overrides });
    const { result } = await mountHook();
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it('shows a chosen day by its date, whatever it says about today', async () => {
    window.history.replaceState(null, '', `${BARE}&date=2026-11-01`);
    fetchSchedulerDay.mockResolvedValue({ ...served('2026-11-01', '2026-11-03', NOON), isToday: true });
    const { result } = await mountHook();
    expect(result.current.data.date).toBe('2026-11-01');
    expect(result.current).toMatchObject({ date: '2026-11-01', isToday: false, loading: false });
  });

  it('does not show a chosen day an answer for another date', async () => {
    window.history.replaceState(null, '', `${BARE}&date=2026-11-01`);
    fetchSchedulerDay.mockResolvedValue(served('2026-11-02', '2026-11-03', NOON));
    const { result } = await mountHook();
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it('keeps the machine clock when the served now cannot be read', async () => {
    fetchSchedulerDay.mockResolvedValue({ ...served('2026-11-03', '2026-11-03', NOON), now: 'nonsense' });
    const { result } = await mountHook();
    expect(result.current.nowMs).toBe(Date.parse(NOON));
  });

  it('answers with null data for an empty answer, and reads no error', async () => {
    fetchSchedulerDay.mockResolvedValue(undefined);
    const { result } = await mountHook();
    expect(result.current).toMatchObject({ data: null, loading: true, error: null });
  });
});

describe('requests', () => {
  it('asks once for today on mount, and once for the chosen day when a date is in the address', async () => {
    await mountHook();
    expect(asked()).toEqual([null]);
    cleanup();
    fetchSchedulerDay.mockClear();
    window.history.replaceState(null, '', `${BARE}&date=2026-11-01`);
    await mountHook();
    expect(asked()).toEqual(['2026-11-01']);
  });

  it('asks for each day it is moved to, and reload asks for the viewed one', async () => {
    const { result } = await mountHook();
    act(() => { result.current.goPrev(); });
    await settle();
    act(() => { result.current.goPrev(); });
    await settle();
    act(() => { result.current.goNext(); });
    await settle();
    await act(async () => { await result.current.reload(); });
    act(() => { result.current.goToday(); });
    await settle();
    await act(async () => { await result.current.reload(); });
    expect(asked()).toEqual([null, '2026-11-02', '2026-11-01', '2026-11-02', '2026-11-02', null, null]);
  });

  it('writes the address as it moves, by replaceState, adding no entry', async () => {
    const { result } = await mountHook();
    const entries = window.history.length;
    act(() => { result.current.goPrev(); });
    expect(window.location.hash).toBe(`${BARE}&date=2026-11-02`);
    act(() => { result.current.goNext(); });
    expect(window.location.hash).toBe(BARE);
    expect(window.history.length).toBe(entries);
  });

  it('does nothing at the ends of the window', async () => {
    window.history.replaceState(null, '', `${BARE}&date=2026-10-27`);
    const { result } = await mountHook();
    expect(result.current.canPrev).toBe(false);
    act(() => { result.current.goPrev(); });
    goToHash(`${BARE}&date=2026-11-10`);
    await settle();
    expect(result.current.canNext).toBe(false);
    act(() => { result.current.goNext(); });
    await settle();
    expect(asked()).toEqual(['2026-10-27', '2026-11-10']);
    expect(window.location.hash).toBe(`${BARE}&date=2026-11-10`);
  });
});

describe('answers out of order', () => {
  it('keeps the newest day when an older request answers later, and ignores a late failure', async () => {
    const first = deferred();
    const second = deferred();
    const third = deferred();
    fetchSchedulerDay.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    const { result } = await mountHook();
    act(() => { result.current.goPrev(); });
    await settle();
    await act(async () => { second.resolve(served('2026-11-02', '2026-11-03', NOON)); });
    expect(result.current.data.date).toBe('2026-11-02');
    await act(async () => { first.resolve(served('2026-11-02', '2026-11-03', '2026-11-03T18:00:00Z')); });
    expect(result.current.nowMs).toBe(Date.parse(NOON));
    act(() => { result.current.reload(); });
    act(() => { result.current.reload(); });
    await settle();
    await act(async () => { third.reject(new Error('late')); });
    expect(result.current.error).toBeNull();
    expect(result.current.data.date).toBe('2026-11-02');
  });

  it('does not reset to today on a late 400 from a day already left', async () => {
    const first = deferred();
    const { result } = await mountHook();
    fetchSchedulerDay.mockReturnValueOnce(first.promise);
    act(() => { result.current.goPrev(); });
    await settle();
    act(() => { result.current.goPrev(); });
    await settle();
    await act(async () => { first.reject({ response: { status: 400 } }); });
    expect(result.current.date).toBe('2026-11-01');
    expect(window.location.hash).toBe(`${BARE}&date=2026-11-01`);
  });

  it('does nothing for an answer that arrives after it has gone', async () => {
    const pending = deferred();
    fetchSchedulerDay.mockReturnValue(pending.promise);
    const { unmount } = await mountHook();
    unmount();
    await act(async () => { pending.resolve(served('2026-11-03', '2026-11-03', NOON)); });
    await elapse(120_000);
    expect(asked()).toEqual([null]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('errors', () => {
  it('says so when the day cannot be read, and drops it on moving to another day', async () => {
    fetchSchedulerDay.mockRejectedValue(new Error('down'));
    const { result } = await mountHook();
    expect(result.current).toMatchObject({ error: 'Failed to load the day', loading: false, data: null });
    fetchSchedulerDay.mockReturnValue(deferred().promise);
    act(() => { result.current.goPrev(); });
    expect(result.current).toMatchObject({ error: null, loading: true });
  });

  it('a 400 for today is an error like any other', async () => {
    fetchSchedulerDay.mockRejectedValue({ response: { status: 400 } });
    const { result } = await mountHook();
    expect(result.current.error).toBe('Failed to load the day');
    expect(asked()).toEqual([null]);
  });

  it('a 400 for a chosen date goes to today and asks for it, keeping no error', async () => {
    window.history.replaceState(null, '', `${BARE}&date=2026-11-01`);
    fetchSchedulerDay.mockRejectedValueOnce({ response: { status: 400 } });
    const { result } = await mountHook();
    await settle();
    expect(asked()).toEqual(['2026-11-01', null]);
    expect(result.current).toMatchObject({ date: '2026-11-03', error: null });
    expect(window.location.hash).toBe(BARE);
  });
});

describe('the address', () => {
  it('drops a date that is today at mount, and a later midnight cannot bring it back', async () => {
    window.history.replaceState(null, '', `${BARE}&date=2026-11-03`);
    const { result } = await mountHook();
    expect(window.location.hash).toBe(BARE);
    expect(asked()).toEqual([null]);
    await elapse(12 * 3_600_000 + 60_000);
    expect(result.current.date).toBe('2026-11-04');
  });

  it('drops an invalid date at mount and on a hashchange, for this tab only', async () => {
    window.history.replaceState(null, '', `${BARE}&date=2026-02-31`);
    const { result } = await mountHook();
    expect(window.location.hash).toBe(BARE);
    goToHash(`${BARE}&date=oops`);
    expect(window.location.hash).toBe(BARE);
    goToHash('#manage/runs?date=oops');
    expect(window.location.hash).toBe('#manage/runs?date=oops');
    expect(result.current.date).toBe('2026-11-03');
  });

  it('keeps the chosen day when the address moves to another tab', async () => {
    const { result } = await mountHook();
    act(() => { result.current.goPrev(); });
    goToHash('#manage/runs');
    expect(result.current.date).toBe('2026-11-02');
  });

  it('follows Back and Forward between days', async () => {
    const { result } = await mountHook();
    goToHash(`${BARE}&date=2026-11-01`);
    await settle();
    expect(result.current.date).toBe('2026-11-01');
    goToHash(BARE);
    await settle();
    expect(result.current.date).toBe('2026-11-03');
    expect(asked()).toEqual([null, '2026-11-01', null]);
  });

  it('does not clean a dirty address that is not this tab\'s at mount', async () => {
    window.history.replaceState(null, '', '#manage/runs?date=oops');
    await mountHook();
    expect(window.location.hash).toBe('#manage/runs?date=oops');
  });
});

describe('the poll', () => {
  it('asks every 30 seconds while today is viewed, and never stacks timers', async () => {
    const { result } = await mountHook();
    expect(vi.getTimerCount()).toBe(2);
    await elapse(30_000);
    await elapse(30_000);
    expect(asked()).toEqual([null, null, null]);
    act(() => { result.current.goPrev(); });
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    await elapse(60_000);
    expect(asked()).toEqual([null, null, null, '2026-11-02']);
    act(() => { result.current.goToday(); });
    await settle();
    expect(vi.getTimerCount()).toBe(2);
  });

  it('skips ticks while its pane is hidden once loaded, but not the first load', async () => {
    const pane = document.createElement('div');
    pane.hidden = true;
    const root = document.createElement('div');
    pane.append(root);
    rootRef.current = root;
    await mountHook();
    await elapse(60_000);
    expect(asked()).toEqual([null]);
    pane.hidden = false;
    await elapse(30_000);
    expect(asked()).toEqual([null, null]);
  });

  it('stops while the page is hidden and asks at once on a return after hours, then keeps one timer', async () => {
    await mountHook();
    setVisibility('hidden');
    await elapse(5 * 3_600_000);
    expect(asked()).toEqual([null]);
    setVisibility('visible');
    await settle();
    expect(asked()).toEqual([null, null]);
    expect(vi.getTimerCount()).toBe(2);
  });

  it('keeps asking while a poll is slow, and shows the newest answer only', async () => {
    const slow = deferred();
    const { result } = await mountHook();
    fetchSchedulerDay.mockReturnValueOnce(slow.promise);
    await elapse(30_000);
    await elapse(30_000);
    await act(async () => { slow.resolve(served('2026-11-03', '2026-11-03', NOON)); });
    expect(result.current.nowMs).toBe(Date.parse(NOON) + 60_000);
  });
});

describe('UK midnight with the page open', () => {
  it('rolls a follower over, asking for the new day', async () => {
    vi.setSystemTime(new Date('2026-11-03T23:59:40Z'));
    const { result } = await mountHook();
    await elapse(30_000);
    expect(result.current).toMatchObject({ date: '2026-11-04', notice: null });
    expect(result.current.data.date).toBe('2026-11-04');
  });

  it.each([
    ['the clocks go forward', '2026-03-29T23:00:00Z', '2026-03-29', '2026-03-30'],
    ['the clocks go back', '2026-10-25T23:59:30Z', '2026-10-25', '2026-10-26'],
  ])('rolls over at UK midnight when %s', async (_name, instant, before, after) => {
    const midnight = Date.parse(instant) + (instant.endsWith(':30Z') ? 30_000 : 0);
    vi.setSystemTime(midnight - 45_000);
    fetchSchedulerDay.mockImplementation(async () => {
      const now = new Date();
      const today = now.getTime() >= midnight ? after : before;
      return dayData({
        date: today, isToday: true, now: now.toISOString(), dayEnd: new Date(
          now.getTime() >= midnight ? midnight + 86_400_000 : midnight,
        ).toISOString(),
      });
    });
    const { result } = await mountHook();
    expect(result.current.date).toBe(before);
    await elapse(60_000);
    expect(result.current.date).toBe(after);
    expect(result.current.data.date).toBe(after);
  });

  it('asks for the new day on the very millisecond the served day ends', async () => {
    vi.setSystemTime(new Date('2026-11-03T23:59:30Z'));
    fetchSchedulerDay.mockResolvedValueOnce(served('2026-11-03', '2026-11-03', '2026-11-03T23:59:30Z'))
      .mockReturnValue(deferred().promise);
    await mountHook();
    await elapse(30_000);
    // The mount, the 30 second poll and the rollover.
    expect(asked()).toEqual([null, null, null]);
  });

  it('asks again on the next tick while the served day has ended and no new one has arrived', async () => {
    vi.setSystemTime(new Date('2026-11-03T23:59:40Z'));
    const stale = served('2026-11-03', '2026-11-03', '2026-11-03T23:59:40Z');
    fetchSchedulerDay.mockResolvedValueOnce(stale).mockReturnValue(deferred().promise);
    const { result } = await mountHook();
    await elapse(30_000);
    const afterFirst = asked().length;
    expect(result.current).toMatchObject({ data: null, loading: true });
    await elapse(30_000);
    expect(asked().length).toBeGreaterThan(afterFirst + 1);
  });

  it('does not ask for a rollover when the served day has no end, or says it is not today', async () => {
    for (const overrides of [{ dayEnd: 'nonsense' }, { isToday: false }]) {
      vi.setSystemTime(new Date('2026-11-03T23:59:40Z'));
      fetchSchedulerDay.mockClear();
      fetchSchedulerDay.mockResolvedValue({
        ...served('2026-11-03', '2026-11-03', '2026-11-03T23:59:40Z'), ...overrides,
      });
      await mountHook();
      await elapse(30_000);
      expect(asked()).toEqual([null, null]);
      cleanup();
    }
  });

  it('moves a reader on the oldest day to the new oldest, with the note, which only a button clears', async () => {
    vi.setSystemTime(new Date('2026-11-03T23:59:40Z'));
    window.history.replaceState(null, '', `${BARE}&date=2026-10-27`);
    const { result } = await mountHook();
    await elapse(30_000);
    expect(result.current).toMatchObject({ date: '2026-10-28', notice: OUTSIDE_WINDOW_NOTE });
    expect(window.location.hash).toBe(`${BARE}&date=2026-10-28`);
    goToHash(`${BARE}&date=2026-11-01`);
    await settle();
    expect(result.current.notice).toBe(OUTSIDE_WINDOW_NOTE);
    act(() => { result.current.goNext(); });
    expect(result.current.notice).toBeNull();
  });

  it('leaves a reader on another day where they are, with no note', async () => {
    vi.setSystemTime(new Date('2026-11-03T23:59:40Z'));
    window.history.replaceState(null, '', `${BARE}&date=2026-11-01`);
    const { result } = await mountHook();
    await elapse(30_000);
    expect(result.current).toMatchObject({ date: '2026-11-01', today: '2026-11-04', notice: null });
    expect(asked()).toEqual(['2026-11-01']);
  });

  it('asks for nothing at midnight for a reader on another day whose answer never came', async () => {
    vi.setSystemTime(new Date('2026-11-03T23:59:40Z'));
    const { result } = await mountHook();
    fetchSchedulerDay.mockReturnValue(deferred().promise);
    act(() => { result.current.goPrev(); });
    await settle();
    await elapse(60_000);
    expect(asked()).toEqual([null, '2026-11-02']);
  });

  it('clears a stale error at midnight', async () => {
    vi.setSystemTime(new Date('2026-11-03T23:59:40Z'));
    window.history.replaceState(null, '', `${BARE}&date=2026-11-01`);
    fetchSchedulerDay.mockRejectedValue(new Error('down'));
    const { result } = await mountHook();
    await elapse(30_000);
    expect(result.current).toMatchObject({ error: null, loading: true });
  });
});

describe('under StrictMode', () => {
  it('asks twice on mount and keeps one answer, one poll and one tick', async () => {
    const { result } = await mountHook({ wrapper: StrictMode });
    expect(asked()).toEqual([null, null]);
    expect(vi.getTimerCount()).toBe(2);
    expect(result.current.data.date).toBe('2026-11-03');
  });
});
