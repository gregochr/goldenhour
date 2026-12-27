import { useEffect } from 'react';

/**
 * Phone only: marks the map view ({@code data-reader-touched}) at the reader's first press, key or wheel anywhere in
 * it, its header included. The place sheet re-does its arrival pan for a late top chrome only until then
 * (`useSheetPan`). Mounted with the map, not with the sheet: a tap that opens a place comes before the sheet exists. A
 * door's press, on This week, is off the view.
 *
 * @returns {null}
 */
export default function MapTouchWatch() {
  useEffect(() => {
    const touched = (e) => {
      const view = e.target.closest?.('[data-map-screen]');
      if (view) view.dataset.readerTouched = 'true';
    };
    const events = ['pointerdown', 'keydown', 'wheel'];
    events.forEach((n) => document.addEventListener(n, touched, true));
    return () => events.forEach((n) => document.removeEventListener(n, touched, true));
  }, []);
  return null;
}
