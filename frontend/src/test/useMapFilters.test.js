/**
 * `useMapFilters` — the map's reader filters, with the two persisted keys (`mapFilterMinStars`,
 * `mapFilterShowStandDown`) read on mount and written or cleared by the named actions.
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
    expect(result.current.showStandDown).toBe(false);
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

  it('shows stand-down only for a saved 1', () => {
    localStorage.setItem('mapFilterShowStandDown', '1');
    expect(renderHook(() => useMapFilters()).result.current.showStandDown).toBe(true);
    localStorage.setItem('mapFilterShowStandDown', '0');
    expect(renderHook(() => useMapFilters()).result.current.showStandDown).toBe(false);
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

  it('toggleShowStandDown writes 1 when turned on and clears when turned off', () => {
    const { result } = renderHook(() => useMapFilters());
    act(() => result.current.toggleShowStandDown());
    expect(result.current.showStandDown).toBe(true);
    expect(localStorage.getItem('mapFilterShowStandDown')).toBe('1');
    act(() => result.current.toggleShowStandDown());
    expect(result.current.showStandDown).toBe(false);
    expect(localStorage.getItem('mapFilterShowStandDown')).toBeNull();
  });

  it('resetShowStandDown turns the lens off and clears the key', () => {
    localStorage.setItem('mapFilterShowStandDown', '1');
    const { result } = renderHook(() => useMapFilters());
    act(() => result.current.resetShowStandDown());
    expect(result.current.showStandDown).toBe(false);
    expect(localStorage.getItem('mapFilterShowStandDown')).toBeNull();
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
    act(() => result.current.toggleShowStandDown());
    expect(result.current.showStandDown).toBe(true);
    act(() => result.current.resetShowStandDown());
    act(() => result.current.resetMinStars());
    expect(result.current.showStandDown).toBe(false);
    expect(result.current.minStars).toBe(DEFAULT_MIN_STARS);
  });
});
