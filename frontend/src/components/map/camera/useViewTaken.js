import { useEffect, useRef } from 'react';
import { VIEW_FRAMED_EVENT, VIEW_TAKEN_EVENT } from './cameraGeometry.js';

/** The keys Leaflet pans with: `panBy`, so neither a `dragstart` nor a `zoomstart`. */
const PAN_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** No move of our own is stamped: one frozen identity. */
const NO_CLOCKS = Object.freeze([]);

/**
 * Whether the view has been taken from the area framing: by Ask's camera or a reframe of the reader's
 * ({@code VIEW_TAKEN_EVENT}), by a door's or Find's own frame ({@code VIEW_FRAMED_EVENT}), or by the reader's hand on the map. A {@code dragstart} is only ever a hand; a
 * {@code zoomstart} (wheel, pinch, double-click, +/−) is one outside the stamped windows of the programmatic moves, the
 * same test {@code TideUpsellDismissOnMapMove} makes; the arrow keys pan without either.
 *
 * @param {object} map the Leaflet map
 * @param {Array<{current: number}>} [ownMoveUntil] the end of each of the app's own latest moves
 * @returns {{current: boolean}} true once taken; the caller clears it
 */
export default function useViewTaken(map, ownMoveUntil = NO_CLOCKS) {
  const takenRef = useRef(false);
  useEffect(() => {
    if (typeof map?.on !== 'function') return undefined;
    const take = () => { takenRef.current = true; };
    const zoom = () => { if (!ownMoveUntil.some((clock) => Date.now() < clock.current)) take(); };
    const key = (event) => { if (PAN_KEYS.has(event.key)) take(); };
    const el = map.getContainer?.();
    map.on(VIEW_TAKEN_EVENT, take);
    map.on(VIEW_FRAMED_EVENT, take);
    map.on('dragstart', take);
    map.on('zoomstart', zoom);
    el?.addEventListener?.('keydown', key);
    return () => {
      map.off(VIEW_TAKEN_EVENT, take);
      map.off(VIEW_FRAMED_EVENT, take);
      map.off('dragstart', take);
      map.off('zoomstart', zoom);
      el?.removeEventListener?.('keydown', key);
    };
  }, [map, ownMoveUntil]);
  return takenRef;
}
