/**
 * `useMapFilters` — the map's reader filters, with the persisted floor (`mapFilterMinStars`) read on mount and
 * written or cleared by the named actions, and the retired stand-down key cleared.
 */
import {
  describe, it, expect, afterEach, vi,
} from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useMapFilters, DEFAULT_MIN_STARS } from '../hooks/useMapFilters.js';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('useMapFilters initial values', () => {
  it('starts at the defaults with empty storage', () => {
    const { result } = renderHook(() => useMapFilters());
    expect(result.current.activeTypeFilters.size).toBe(0);
    expect(result.current.minStars).toBe(DEFAULT_MIN_STARS);
    expect(DEFAULT_MIN_STARS).toBe(3);
    expect(result.current.showUnrated).toBe(false);
    expect(result.current.darkSkyFilter).toBe(false);
  });

  it('reads a saved floor of 4', () => {
    localStorage.setItem('mapFilterMinStars', '4');
    const { result } = renderHook(() => useMapFilters());
    expect(result.current.minStars).toBe(4);
  });

  it.each(['9', '0', 'abc'])('falls back to the default for a saved floor of %s', (saved) => {
    localStorage.setItem('mapFilterMinStars', saved);
    const { result } = renderHook(() => useMapFilters());
    expect(result.current.minStars).toBe(DEFAULT_MIN_STARS);
  });

});

describe('the retired stand-down toggle', () => {
  it('clears its saved key on the first visit, and leaves the other filters saved', () => {
    localStorage.setItem('mapFilterShowStandDown', '1');
    localStorage.setItem('mapFilterMinStars', '4');
    const { result } = renderHook(() => useMapFilters());
    expect(localStorage.getItem('mapFilterShowStandDown')).toBeNull();
    expect(localStorage.getItem('mapFilterMinStars')).toBe('4');
    expect(result.current).not.toHaveProperty('toggleShowStandDown');
  });
});

describe('useMapFilters actions', () => {
  it.each([[1, 1], [2, 1], [3, 3], [4, 4], [5, 4]])(
    'setMinStarsPersisted sets and writes a requested %s as %s', (requested, floor) => {
      const { result } = renderHook(() => useMapFilters());
      act(() => result.current.setMinStarsPersisted(requested));
      expect(result.current.minStars).toBe(floor);
      expect(localStorage.getItem('mapFilterMinStars')).toBe(String(floor));
    },
  );

  it('setMinStarsInMemory normalises too', () => {
    const { result } = renderHook(() => useMapFilters());
    act(() => result.current.setMinStarsInMemory(5));
    expect(result.current.minStars).toBe(4);
  });

  it('setMinStarsInMemory sets the floor without touching storage', () => {
    const { result } = renderHook(() => useMapFilters());
    act(() => result.current.setMinStarsInMemory(1));
    expect(result.current.minStars).toBe(1);
    expect(localStorage.getItem('mapFilterMinStars')).toBeNull();
  });

  it('resetMinStars restores the default and clears the saved floor', () => {
    localStorage.setItem('mapFilterMinStars', '5');
    const { result } = renderHook(() => useMapFilters());
    expect(result.current.minStars).toBe(4);
    act(() => result.current.resetMinStars());
    expect(result.current.minStars).toBe(DEFAULT_MIN_STARS);
    expect(localStorage.getItem('mapFilterMinStars')).toBeNull();
  });

  it('toggleShowUnrated and toggleDarkSky flip their values', () => {
    const { result } = renderHook(() => useMapFilters());
    act(() => result.current.toggleShowUnrated());
    act(() => result.current.toggleDarkSky());
    expect(result.current.showUnrated).toBe(true);
    expect(result.current.darkSkyFilter).toBe(true);
    act(() => result.current.toggleShowUnrated());
    act(() => result.current.toggleDarkSky());
    expect(result.current.showUnrated).toBe(false);
    expect(result.current.darkSkyFilter).toBe(false);
  });

  it('the raw setters accept values and updaters', () => {
    const { result } = renderHook(() => useMapFilters());
    act(() => result.current.setActiveTypeFilters(new Set(['COASTAL'])));
    act(() => result.current.setActiveTypeFilters((prev) => new Set([...prev, 'HILL'])));
    expect([...result.current.activeTypeFilters]).toEqual(['COASTAL', 'HILL']);
    act(() => result.current.setDarkSkyFilter(true));
    expect(result.current.darkSkyFilter).toBe(true);
    act(() => result.current.setDarkSkyFilter((v) => !v));
    expect(result.current.darkSkyFilter).toBe(false);
    act(() => result.current.setShowUnrated(true));
    expect(result.current.showUnrated).toBe(true);
    act(() => result.current.setShowUnrated((v) => !v));
    expect(result.current.showUnrated).toBe(false);
  });

  it('keeps working when storage throws SecurityError', () => {
    const deny = () => { throw new DOMException('denied', 'SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: deny, setItem: deny, removeItem: deny });
    const { result } = renderHook(() => useMapFilters());
    expect(result.current.minStars).toBe(DEFAULT_MIN_STARS);
    act(() => result.current.setMinStarsPersisted(4));
    expect(result.current.minStars).toBe(4);
    act(() => result.current.resetMinStars());
    expect(result.current.minStars).toBe(DEFAULT_MIN_STARS);
  });
});
