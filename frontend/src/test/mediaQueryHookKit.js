import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

/**
 * The cases every one-media-query hook answers the same way, registered into the caller's `describe` over a stubbed
 * `matchMedia`. Which query the hook asks for is the suite's own case.
 *
 * @param {() => boolean} useHook the hook under test
 * @param {object} viewports the words for the two cases' titles
 * @param {string} viewports.matching a viewport the query matches
 * @param {string} viewports.other one it does not
 */
export function itFollowsItsMediaQuery(useHook, { matching, other }) {
  let listeners;
  let currentMatches;

  beforeEach(() => {
    listeners = [];
    currentMatches = false;

    vi.stubGlobal('matchMedia', vi.fn((query) => ({
      matches: currentMatches,
      media: query,
      addEventListener: (_event, handler) => { listeners.push(handler); },
      removeEventListener: (_event, handler) => {
        listeners = listeners.filter((h) => h !== handler);
      },
    })));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it(`returns true when viewport is ${matching}`, () => {
    currentMatches = true;
    const { result } = renderHook(() => useHook());
    expect(result.current).toBe(true);
  });

  it(`returns false when viewport is ${other}`, () => {
    currentMatches = false;
    const { result } = renderHook(() => useHook());
    expect(result.current).toBe(false);
  });

  it('updates when media query changes', () => {
    currentMatches = false;
    const { result } = renderHook(() => useHook());
    expect(result.current).toBe(false);

    act(() => {
      listeners.forEach((h) => h({ matches: true }));
    });
    expect(result.current).toBe(true);

    act(() => {
      listeners.forEach((h) => h({ matches: false }));
    });
    expect(result.current).toBe(false);
  });

  it('cleans up listener on unmount', () => {
    currentMatches = false;
    const { unmount } = renderHook(() => useHook());
    expect(listeners.length).toBe(1);
    unmount();
    expect(listeners.length).toBe(0);
  });
}
