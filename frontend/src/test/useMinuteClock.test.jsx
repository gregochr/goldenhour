import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import useMinuteClock from '../hooks/useMinuteClock.js';

afterEach(() => { vi.useRealTimers(); });

describe('useMinuteClock', () => {
  it('reads the clock on mounting and again each minute, and stops on unmounting', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { result, unmount } = renderHook(() => useMinuteClock());
    expect(result.current).toBe(1_000_000);

    act(() => { vi.advanceTimersByTime(59_999); });
    expect(result.current).toBe(1_000_000);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe(1_060_000);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
