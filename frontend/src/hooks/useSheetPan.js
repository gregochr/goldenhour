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

/**
 * Keeps the selected place above the phone's place sheet (one-place-card-plan.md section 4): the sheet's first view is
 * measured, reported to the caller (the map's door fits and Ask's camera take it as their bottom inset), and the map is
 * panned so the place stays clear of it, once per selection ({@link usePlacePan}), and again only when the sheet's own
 * growth covers a place that was clear.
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
  useLayoutEffect(() => { heightRef.current = 0; }, [locKey]);

  const measure = useCallback(() => {
    const node = sheetRef.current;
    if (!node || expandedRef.current) return;
    const height = node.offsetHeight;
    const before = heightRef.current;
    if (height === before) return;
    heightRef.current = height;
    latestRef.current.onHeight?.(height);
    const container = map?.getContainer?.();
    const place = latestRef.current.location;
    if (!before || !container || !place || typeof map?.latLngToContainerPoint !== 'function') return;
    const psh = restingPeek(container);
    const { x, y } = map.latLngToContainerPoint([place.lat, place.lon]);
    const size = map.getSize();
    if (newlyCovered({
      x, y, width: size.x, height: size.y, before: before + psh, after: height + psh,
    })) {
      // Look again.
      pannedForRef.current = null;
      attemptPan();
    }
  }, [map, sheetRef, attemptPan, pannedForRef]);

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
      latestRef.current.onHeight?.(0);
    };
  }, [shown]);
}
