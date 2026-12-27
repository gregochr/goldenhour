import { describe, it, expect, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useIsDesktop } from '../hooks/useIsDesktop.js';

const original = globalThis.matchMedia;
afterEach(() => { globalThis.matchMedia = original; });

/** A matchMedia stub whose single query can be flipped by the test. */
function stubMatchMedia(initial) {
  const listeners = new Set();
  globalThis.matchMedia = (query) => ({
    matches: initial,
    media: query,
    addEventListener: (_type, fn) => listeners.add(fn),
    removeEventListener: (_type, fn) => listeners.delete(fn),
  });
  return { fire: (matches) => listeners.forEach((fn) => fn({ matches })), listeners };
}

describe('useIsDesktop', () => {
  it('reads the 1024 px query once and follows its changes', () => {
    const media = stubMatchMedia(false);
    const { result } = renderHook(() => useIsDesktop());
    expect(result.current).toBe(false);
    act(() => media.fire(true));
    expect(result.current).toBe(true);
  });

  it('starts true on a wide screen and stops listening on unmount', () => {
    const media = stubMatchMedia(true);
    const { result, unmount } = renderHook(() => useIsDesktop());
    expect(result.current).toBe(true);
    expect(media.listeners.size).toBe(1);
    unmount();
    expect(media.listeners.size).toBe(0);
  });
});
