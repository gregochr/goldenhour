import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useThisWeekDrawn from '../hooks/useThisWeekDrawn.js';

/** `usePendingSlow`'s threshold. */
const SLOW_MS = 10_000;
const WAITING = {
  loading: false, hasCards: true, hasSpots: true, placesPending: false, holding: false,
};

const drawnHook = (input) => renderHook((p) => useThisWeekDrawn(p), { initialProps: { ...WAITING, ...input } });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('useThisWeekDrawn', () => {
  it.each([
    ['the briefing is in flight', { loading: true, hasCards: false }],
    ['the strip has yet to commit', {}],
    ['the places are still coming', { hasSpots: false, placesPending: true }],
    ['the first drawing is held', { hasSpots: false, holding: true }],
  ])('waits while %s', (_, input) => {
    expect(drawnHook(input).result.current.phase).toBe('waiting');
  });

  it.each([
    ['the briefing has settled with no cards', { hasCards: false }],
    ['the places have settled with none', { hasSpots: false }],
  ])('is drawn at once when %s: the strip can never commit', (_, input) => {
    expect(drawnHook(input).result.current.phase).toBe('drawn');
  });

  it('is drawn once the strip reports its commit, and stays drawn when the answers go back', () => {
    const { result, rerender } = drawnHook({});

    act(() => { result.current.onStripDrawn(); });
    expect(result.current.phase).toBe('drawn');

    rerender({ ...WAITING, loading: true, hasCards: false });
    expect(result.current.phase).toBe('drawn');
  });

  it('turns slow past the threshold, and drawn still wins', () => {
    const { result } = drawnHook({ loading: true });

    act(() => { vi.advanceTimersByTime(SLOW_MS - 1); });
    expect(result.current.phase).toBe('waiting');
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current.phase).toBe('slow');

    act(() => { result.current.onStripDrawn(); });
    expect(result.current.phase).toBe('drawn');
  });

  it('leaves no timer behind when it is drawn or unmounted', () => {
    const drawn = drawnHook({});
    act(() => { drawn.result.current.onStripDrawn(); });
    expect(vi.getTimerCount()).toBe(0);

    const waiting = drawnHook({ loading: true });
    waiting.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
