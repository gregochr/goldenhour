import { useState, useEffect } from 'react';
import { PHONE_QUERY } from '../utils/phoneLayout.js';

/**
 * Detects whether the window draws the phone layout ({@link PHONE_QUERY}: narrower than 640px, or upright and narrower
 * than 760px).
 * Listens for resize and orientation changes via MediaQueryList.
 *
 * @returns {boolean} True when the window draws the phone layout.
 */
export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(PHONE_QUERY).matches;
  });

  useEffect(() => {
    const mql = window.matchMedia(PHONE_QUERY);
    const handler = (e) => setIsMobile(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  return isMobile;
}
