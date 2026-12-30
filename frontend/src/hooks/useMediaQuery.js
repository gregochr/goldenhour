import { useCallback, useSyncExternalStore } from 'react';

/** Whether `query` matches now; false where there is no `matchMedia`. */
export function matchesNow(query) {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(query).matches);
}

/**
 * {@link matchesNow} as state: re-renders when the window stops or starts matching.
 *
 * @param {string} query a media query
 * @returns {boolean}
 */
export function useMediaQuery(query) {
  const subscribe = useCallback((changed) => {
    const list = window.matchMedia?.(query);
    list?.addEventListener('change', changed);
    return () => list?.removeEventListener('change', changed);
  }, [query]);
  return useSyncExternalStore(subscribe, () => matchesNow(query), () => false);
}
