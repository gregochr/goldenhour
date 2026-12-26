import { useLayoutEffect } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAuthLinkTokens } from '../hooks/useAuthLinkTokens.js';
import useHashSelection from '../hooks/useHashSelection.js';
import useLocationFilters from '../hooks/useLocationFilters.js';
import { useFollowManageHash } from '../hooks/useManageTab.js';
import useOperationsRoute from '../hooks/useOperationsRoute.js';
import useRunsAddress from '../hooks/useRunsAddress.js';
import useSchedulerDay from '../hooks/useSchedulerDay.js';
import useSchedulerTab from '../hooks/useSchedulerTab.js';
import { fetchSchedulerDay } from '../api/schedulerApi';

// A hook reads the hash as it renders and listens from an effect. A hash written between the two is followed.
vi.mock('../api/schedulerApi', () => ({ fetchSchedulerDay: vi.fn(async () => ({})) }));

/** Writes the address with no event, as a write nobody was listening for. */
const write = (hash, path = '/') => window.history.replaceState(null, '', `${path}${hash}`);

/** Renders the hook, writing {@code late} (if any) after the first render and before any effect. */
async function renderAt(hook, start, late = null, path = '/') {
  write(start, path);
  const renders = { count: 0 };
  function Late({ children }) {
    useLayoutEffect(() => { if (late != null) write(late, path); }, []);
    return children;
  }
  const view = renderHook(() => { renders.count += 1; return hook(); }, { wrapper: Late });
  await act(async () => {});
  return { ...view, renders };
}

const regions = [{ id: 3 }];
const rootRef = { current: null };
const setGroup = vi.fn();
const setTab = vi.fn();

// Each: the hook, the address as first drawn and as then written, and what it reads of each.
const HOOKS = [
  ['useHashSelection', () => useHashSelection('users').selectedId,
    ['#manage/users', '#manage/users/7'], [null, 7]],
  ['useRunsAddress', () => useRunsAddress().query.view,
    ['#manage/runs', '#manage/runs?view=timing'], ['day', 'timing']],
  ['useOperationsRoute', () => useOperationsRoute({ allowed: true }).isOpen,
    ['', '#manage/runs'], [false, true]],
  ['useLocationFilters', () => useLocationFilters([], regions).region,
    ['#manage/locations', '#manage/locations?region=3'], ['ALL', '3']],
  ['useSchedulerTab', () => useSchedulerTab().view,
    ['#manage/scheduler?view=day', '#manage/scheduler?view=all'], ['day', 'all']],
];

beforeEach(() => vi.clearAllMocks());
afterEach(() => write(''));

describe('A hash written before the hook listens', () => {
  it.each(HOOKS)('is followed by %s, with no history entry', async (_, hook, [start, late], [, after]) => {
    const entries = window.history.length;

    const { result } = await renderAt(hook, start, late);

    expect(result.current).toBe(after);
    expect(window.history.length).toBe(entries);
  });

  it.each(HOOKS)('costs %s no second render when nothing moved', async (_, hook, [start], [before]) => {
    const { result, renders } = await renderAt(hook, start);

    expect(result.current).toBe(before);
    expect(renders.count).toBe(1);
  });

  it('is followed by useFollowManageHash, which otherwise sets nothing', async () => {
    const useFollow = () => useFollowManageHash(setGroup, setTab);
    await renderAt(useFollow, '#manage/runs');
    expect(setTab).not.toHaveBeenCalled();

    await renderAt(useFollow, '#manage/runs', '#manage/users');

    expect(setTab).toHaveBeenCalledWith('users');
    expect(setGroup).toHaveBeenCalledWith('people');
  });

  it('is followed by useSchedulerDay, which reads the new day last', async () => {
    const { result } = await renderAt(() => useSchedulerDay(rootRef).date,
      '#manage/scheduler', `#manage/scheduler?date=${tomorrow()}`);

    expect(result.current).toBe(tomorrow());
    expect(fetchSchedulerDay).toHaveBeenLastCalledWith(tomorrow());
  });

  it('costs useSchedulerDay one read when nothing moved', async () => {
    await renderAt(() => useSchedulerDay(rootRef).date, '#manage/scheduler');

    expect(fetchSchedulerDay).toHaveBeenCalledTimes(1);
  });

  it('is followed by useAuthLinkTokens for a second verification link', async () => {
    const { result } = await renderAt(() => useAuthLinkTokens(null).verifyToken,
      '', '#token=late', '/verify');

    expect(result.current).toBe('late');
  });
});

/** Tomorrow's UK date, inside the Day's navigation. */
function tomorrow() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(Date.now() + 86_400_000);
}
