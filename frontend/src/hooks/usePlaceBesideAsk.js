import { useCallback, useRef, useSyncExternalStore } from 'react';
import { placePanelBesideAsk } from '../utils/mapCallout.js';

/** Subscribes to the window's resize, the one thing (with the page zoom, which resizes it) that moves the answer. */
function subscribeResize(onChange) {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

/**
 * Whether the Map's place panel sits BESIDE Ask's dock (at the map's edge, Ask visible to its right) rather than
 * stacked over it (map-place-panel-plan.md section 3 and section 6 #22): {@link placePanelBesideAsk} over the document's
 * measured width, kept current as the window resizes, with its hysteresis remembered between decisions. Measured from
 * {@code documentElement.clientWidth}, never from the map pane, which is animating while the dock opens.
 *
 * @param {?string} band the dock's band ({@code 'desktop'} or {@code 'wide'}), or null where there is no dock
 * @returns {boolean} true when the panel and Ask can both be seen
 */
export default function usePlaceBesideAsk(band) {
  const wasBeside = useRef(false);
  const snapshot = useCallback(() => {
    const next = placePanelBesideAsk({
      viewportWidth: document.documentElement.clientWidth,
      band,
      wasBeside: wasBeside.current,
    });
    wasBeside.current = next;
    return next;
  }, [band]);
  return useSyncExternalStore(subscribeResize, snapshot, () => false);
}
