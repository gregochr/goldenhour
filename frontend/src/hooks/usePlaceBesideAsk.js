import {
  useCallback, useEffect, useRef, useState, useSyncExternalStore,
} from 'react';
import { placePanelBesideAsk } from '../utils/mapCallout.js';

/** How long the pane's width must hold still before it is trusted: the dock animates in over 280ms, ms. */
export const PANE_SETTLE_MS = 320;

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
 * @param {number} [paneWidth] the map pane's current width, px: once it has held still for {@link PANE_SETTLE_MS} it is the
 *        width the 900px is measured on (the shell's gutters are in it), instead of the viewport estimate
 * @returns {boolean} true when the panel and Ask can both be seen
 */
export default function usePlaceBesideAsk(band, paneWidth = 0) {
  const wasBeside = useRef(false);
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(paneWidth), PANE_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [paneWidth]);
  const snapshot = useCallback(() => {
    const next = placePanelBesideAsk({
      viewportWidth: document.documentElement.clientWidth,
      band,
      wasBeside: wasBeside.current,
      mapWidth: settled,
    });
    wasBeside.current = next;
    return next;
  }, [band, settled]);
  return useSyncExternalStore(subscribeResize, snapshot, () => false);
}
