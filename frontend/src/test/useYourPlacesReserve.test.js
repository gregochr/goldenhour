import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import useYourPlacesReserve, { YOUR_PLACES_HEIGHT_KEY } from '../hooks/useYourPlacesReserve.js';
import { clearSwrCache, readSwrCache, writeSwrCache } from '../utils/swrCache.js';

const reserve = (settled) => renderHook((p) => useYourPlacesReserve(p.settled), { initialProps: { settled } });
const kept = () => readSwrCache(YOUR_PLACES_HEIGHT_KEY);

/** A drawn section of a given height (jsdom lays nothing out). */
function drawSection(testId, height) {
  const node = document.createElement('div');
  node.dataset.testid = testId;
  Object.defineProperty(node, 'offsetHeight', { value: height });
  document.body.appendChild(node);
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('useYourPlacesReserve', () => {
  it('holds nothing on a first visit', () => {
    expect(reserve(false).result.current).toBe(0);
  });

  it('holds the height last drawn at this width until settled, and latches', () => {
    writeSwrCache(YOUR_PLACES_HEIGHT_KEY, { w: window.innerWidth, h: 44 });
    drawSection('your-places-hint', 44);
    const { result, rerender } = reserve(false);
    expect(result.current).toBe(44);

    rerender({ settled: true });
    expect(result.current).toBe(0);

    rerender({ settled: false });
    expect(result.current).toBe(0);
  });

  it('holds nothing at another width', () => {
    writeSwrCache(YOUR_PLACES_HEIGHT_KEY, { w: window.innerWidth + 1, h: 44 });

    expect(reserve(false).result.current).toBe(0);
  });

  it('keeps the height the section draws once settled', () => {
    drawSection('your-places', 116);

    reserve(true);

    expect(kept()).toStrictEqual({ w: window.innerWidth, h: 116 });
  });

  it('forgets the height when the section draws nothing', () => {
    writeSwrCache(YOUR_PLACES_HEIGHT_KEY, { w: window.innerWidth, h: 44 });

    reserve(true);

    expect(kept()).toStrictEqual({ w: window.innerWidth, h: 0 });
  });

  it('keeps what it had while the section is not displayed', () => {
    writeSwrCache(YOUR_PLACES_HEIGHT_KEY, { w: window.innerWidth, h: 44 });
    drawSection('your-places', 0);

    reserve(true);

    expect(kept()).toStrictEqual({ w: window.innerWidth, h: 44 });
  });

  it('is swept with the rest of the cache at sign-out', () => {
    drawSection('your-places', 116);
    reserve(true);

    clearSwrCache();

    expect(kept()).toBeNull();
  });
});
