import { useCallback, useSyncExternalStore } from 'react';
import { isPaidRunOut, subscribePaidRuns } from '../utils/paidRuns.js';

/**
 * @param {string} key one of the run keys in {@code utils/paidRuns.js}
 * @returns {boolean} whether that run is out, re-rendering when it changes
 */
export default function usePaidRunOut(key) {
  const read = useCallback(() => isPaidRunOut(key), [key]);
  return useSyncExternalStore(subscribePaidRuns, read);
}
