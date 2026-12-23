import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { usePlacePan } from './usePlacePan.js';
import { newlyCovered, placeSheetPan } from '../utils/placeSheet.js';
import { PEEK_HEIGHT } from '../utils/askPeek.js';

/** The top chrome group a place must stay below. */
const TOP_CHROME_SELECTOR = '[data-testid="wf-map-chrome-tl"] *';

/** `--psh`, the peek bar's resting height the sheet stands on. */
function restingPeek(container) {
  const pane = container.closest('.wf-map-tab');
  const psh = pane ? Number.parseFloat(getComputedStyle(pane).getPropertyValue('--psh')) : Number.NaN;
  return psh > 0 ? psh : PEEK_HEIGHT.resting;
}

/** The lowest edge of the top chrome, in container pixels; 0 when none is measured. */
function chromeBottom(container) {
  const origin = container.getBoundingClientRect().top;
  return [...(container.parentElement?.querySelectorAll(TOP_CHROME_SELECTOR) ?? [])]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 1 && r.height > 1)
    .reduce((lowest, r) => Math.max(lowest, r.bottom - origin), 0);
}

/** Where the place is in the map's frame, or null when the map cannot say. */
function frameOf(map, place) {
  if (!map?.getContainer?.() || !place || typeof map.latLngToContainerPoint !== 'function') return null;
  const { x, y } = map.latLngToContainerPoint([place.lat, place.lon]);
  const size = map.getSize();
  return {
    x, y, width: size.x, height: size.y,
  };
}

/** Leaflet caches its size: bring it up to date before a commit's shorter map is judged. */
function syncSize(map) {
  const height = map?.getContainer?.()?.offsetHeight;
  if (height > 0 && typeof map.getSize === 'function' && map.getSize().y !== height) {
    map.invalidateSize?.({ animate: false });
  }
}

/** Whether the map's box is no longer the height it was at the last measure. */
function frameChanged(map, was) {
  const height = map?.getContainer?.()?.offsetHeight;
  return was != null && height > 0 && height !== was.height;
}

/**
 * Keeps the selected place above the phone's place sheet (one-place-card-plan.md section 4): the sheet's first view is
 * measured, reported to the caller (the map's door fits and Ask's camera take it as their bottom inset), and the map is
 * panned so the place stays clear of it, once per selection ({@link usePlacePan}), and again only when the sheet's
 * growth, or the map shortening under it, covers a place that was clear at the last measure.
 *
 * @param {?object} map the Leaflet map
 * @param {object} args {@link usePlacePan}'s arguments less {@code offsetFor}, plus
 * @param {{current: ?HTMLElement}} args.sheetRef the sheet
 * @param {boolean} args.expanded the full view is showing: the first view's last measure stands
 * @param {?function(number): void} [args.onHeight] told the first view's height, and 0 when the sheet goes
 * @returns {void}
 */
export function useSheetPan(map, {
  location, locKey, sheetRef, expanded, onHeight = null, onProgrammaticMove = null, flyInFlightRef = null,
  viewTakenRef = null,
}) {
  const heightRef = useRef(0);
  // The place's position, the frame and the cover as of the last measure: what "was clear" is judged with.
  const wasRef = useRef(null);
  const offsetFor = ({ container, size, point }) => placeSheetPan({
    point, size, cover: restingPeek(container) + heightRef.current, top: chromeBottom(container),
  });
  const { attemptPan, pannedForRef } = usePlacePan(map, {
    location, locKey, offsetFor, onProgrammaticMove, flyInFlightRef, viewTakenRef,
  });

  const shown = location != null;
  const expandedRef = useRef(expanded);
  useLayoutEffect(() => { expandedRef.current = expanded; }, [expanded]);
  const latestRef = useRef(null);
  useLayoutEffect(() => { latestRef.current = { location, onHeight }; });

  // A new place is measured afresh: its first pan is `usePlacePan`'s own, never the growth rule below.
  useLayoutEffect(() => {
    heightRef.current = 0;
    wasRef.current = null;
  }, [locKey]);

  const measure = useCallback(() => {
    const node = sheetRef.current;
    if (!node || expandedRef.current) return;
    const height = node.offsetHeight;
    const before = heightRef.current;
    // Read before the map is resized: its own `resize` must not overwrite what was.
    const was = wasRef.current;
    if (height === before && !frameChanged(map, was)) return;
    heightRef.current = height;
    if (height !== before) latestRef.current.onHeight?.(height);
    syncSize(map);
    const frame = frameOf(map, latestRef.current.location);
    if (!frame) return;
    const now = { ...frame, cover: height + restingPeek(map.getContainer()) };
    wasRef.current = now;
    if (before && was && newlyCovered(was, now)) {
      // Look again.
      pannedForRef.current = null;
      attemptPan();
    }
  }, [map, sheetRef, attemptPan, pannedForRef]);

  // A move between measures (the reader's pan, a door's fly, our own pan) is where the place was. A move that came of a
  // resize is left for the measure to judge.
  useEffect(() => {
    if (!shown || typeof map?.on !== 'function') return undefined;
    const remember = () => {
      const was = wasRef.current;
      const frame = was && frameOf(map, latestRef.current.location);
      if (frame && frame.height === was.height) wasRef.current = { ...frame, cover: was.cover };
    };
    map.on('moveend', remember);
    return () => map.off('moveend', remember);
  }, [map, shown]);

  // Measured before the pan's passive effect runs, so the first pan already knows the sheet's height; then on every
  // change of the sheet's box (content landing late, a window step).
  useLayoutEffect(() => { measure(); });
  useEffect(() => {
    const node = sheetRef.current;
    if (!shown || !node || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [shown, sheetRef, measure]);
  useEffect(() => {
    if (!shown) return undefined;
    return () => {
      heightRef.current = 0;
      wasRef.current = null;
      latestRef.current.onHeight?.(0);
    };
  }, [shown]);
}
