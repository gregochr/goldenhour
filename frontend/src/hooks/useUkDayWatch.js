import { useEffect, useRef } from 'react';
import { ukDateStr } from '../utils/mapDates.js';

/** How often the day is re-read. A slept or hidden tab is also checked when it comes back. */
const CHECK_MS = 30000;

/**
 * Calls {@code onNewDay} once the UK date (the app's clock) is no longer {@code day}, for as long as
 * {@code active}.
 *
 * @param {boolean} active
 * @param {string} [day] the UK date something on screen was worked out for, YYYY-MM-DD
 * @param {() => void} onNewDay
 */
export function useUkDayWatch(active, day, onNewDay) {
  const onNewDayRef = useRef(onNewDay);
  useEffect(() => { onNewDayRef.current = onNewDay; });
  useEffect(() => {
    if (!active) return undefined;
    const check = () => {
      if (ukDateStr() !== day) onNewDayRef.current();
    };
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [active, day]);
}
