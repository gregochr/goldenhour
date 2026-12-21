import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import usePendingSlow from '../hooks/usePendingSlow.js';

/**
 * The Plan pane's "this is taking a while" flag (shell-app-split-plan.md W3): armed on a plain timer 10 s after
 * `loading` turns true, cleared when `loading` goes false or the shell unmounts, never reset.
 */
describe('usePendingSlow', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts false and stays false up to the last millisecond before ten seconds', () => {
    const { result } = renderHook(() => usePendingSlow(true));
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(9_999); });
    expect(result.current).toBe(false);
  });

  it('turns true at exactly ten seconds of loading', () => {
    const { result } = renderHook(() => usePendingSlow(true));
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(result.current).toBe(true);
  });

  it('never arms while not loading', () => {
    const { result } = renderHook(() => usePendingSlow(false));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(result.current).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the timer when loading ends before ten seconds', () => {
    const { result, rerender } = renderHook(({ loading }) => usePendingSlow(loading), {
      initialProps: { loading: true },
    });
    expect(vi.getTimerCount()).toBe(1);
    act(() => { vi.advanceTimersByTime(9_000); });
    rerender({ loading: false });
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(result.current).toBe(false);
  });

  it('clears the timer on unmount', () => {
    const { unmount } = renderHook(() => usePendingSlow(true));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps true after loading ends: there is no reset branch', () => {
    const { result, rerender } = renderHook(({ loading }) => usePendingSlow(loading), {
      initialProps: { loading: true },
    });
    act(() => { vi.advanceTimersByTime(10_000); });
    rerender({ loading: false });
    expect(result.current).toBe(true);
  });

  it('re-arms from zero when loading turns true again', () => {
    const { result, rerender } = renderHook(({ loading }) => usePendingSlow(loading), {
      initialProps: { loading: true },
    });
    act(() => { vi.advanceTimersByTime(6_000); });
    rerender({ loading: false });
    rerender({ loading: true });
    act(() => { vi.advanceTimersByTime(9_999); });
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe(true);
  });
});
