import { useState, useEffect } from 'react';

const DESKTOP_QUERY = '(min-width: 1024px)';

/**
 * Whether the viewport is desktop-sized (1024 px and wider), where Further ahead draws its list and detail side by side.
 * The 640 to 1023 band keeps the phone layout. Mirrors {@link useIsMobile}: listens for resize and orientation changes.
 *
 * @returns {boolean} True when the viewport is 1024 px wide or wider.
 */
export function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);

  useEffect(() => {
    const mql = window.matchMedia(DESKTOP_QUERY);
    const handler = (e) => setIsDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  return isDesktop;
}

export default useIsDesktop;
