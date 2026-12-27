/**
 * The pastness timer's two rules that the map's own suites cannot see (mapview-split-plan.md, step M9): the wait past
 * a boundary, and re-arming when the served lists change. On screen a later render hides either one.
 */
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePastnessTimer } from '../hooks/useMapClockTicks.js';
import { PAST_TICK_EPSILON_MS } from '../utils/mapViewConstants.js';

const endingAt = (time) => [{ date: '2026-01-16', windowEnd: `2026-01-16T${time}:00` }];
const NO_PAST = [];

function start(bigSeas) {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-01-16T12:00:00Z'));
  const clockTicks = { pastTick: 0, setPastTick: vi.fn() };
  const view = renderHook(
    (lists) => usePastnessTimer({ clockTicks, pastSolarWindows: NO_PAST, ...lists }),
    { initialProps: { bigSeas } },
  );
  return { view, bumped: clockTicks.setPastTick };
}

afterEach(() => { vi.useRealTimers(); });

describe('usePastnessTimer', () => {
  it('bumps just after a boundary, not on it: the elapsed test is strictly later-than', () => {
    const { bumped } = start(endingAt('12:01'));

    vi.advanceTimersByTime(60 * 1000);
    expect(bumped).not.toHaveBeenCalled();
    vi.advanceTimersByTime(PAST_TICK_EPSILON_MS);

    expect(bumped).toHaveBeenCalledTimes(1);
  });

  it('re-arms on a poll that brings a Big seas window ending sooner', () => {
    const { view, bumped } = start(endingAt('13:00'));

    view.rerender({ bigSeas: endingAt('12:01') });
    vi.advanceTimersByTime(61 * 1000);

    expect(bumped).toHaveBeenCalledTimes(1);
  });
});
