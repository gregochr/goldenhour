import { useEffect } from 'react';

/**
 * Phone only: marks the map pane ({@code data-reader-touched}) at the reader's first press, key or wheel on it. The
 * place sheet re-does its arrival pan for a late top chrome only until then (`useSheetPan`). Mounted with the map, not
 * with the sheet: a tap that opens a place comes before the sheet exists. A door's press, on This week, is off the pane.
 *
 * @returns {null}
 */
export default function MapTouchWatch() {
  useEffect(() => {
    const touched = (e) => {
      const pane = e.target.closest?.('.wf-map-tab');
      if (pane) pane.dataset.readerTouched = 'true';
    };
    const events = ['pointerdown', 'keydown', 'wheel'];
    events.forEach((n) => document.addEventListener(n, touched, true));
    return () => events.forEach((n) => document.removeEventListener(n, touched, true));
  }, []);
  return null;
}
