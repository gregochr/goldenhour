import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { usePlacePan } from './usePlacePan.js';
import { prefersReducedMotion } from '../utils/askCamera.js';
import { newlyCovered, placeSheetPan } from '../utils/placeSheet.js';
import { PEEK_HEIGHT } from '../utils/askPeek.js';

/** The top chrome group a place must stay below. */
const TOP_CHROME_SELECTOR = '[data-testid="wf-map-chrome-tl"] *';

/** `--psh`, the peek bar's resting height the sheet stands on. */
export function restingPeek(container) {
  const pane = container.closest('.wf-map-tab');
  const psh = pane ? Number.parseFloat(getComputedStyle(pane).getPropertyValue('--psh')) : Number.NaN;
  return psh > 0 ? psh : PEEK_HEIGHT.resting;
}

/** The lowest edge of the top chrome, in container pixels; 0 when none is measured. A warning's popover is not chrome. */
export function chromeBottom(container) {
  const origin = container.getBoundingClientRect().top;
  return [...(container.parentElement?.querySelectorAll(TOP_CHROME_SELECTOR) ?? [])]
    // An open warning's popover is over the map for a moment: it never pans it.
    .filter((el) => !el.closest('.wf-warnpop'))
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

/** Whether the place is still where the last pan left it: nothing else has moved the map, and no pan is under way. */
function whereLeft(frame, pan) {
  return Math.abs(frame.x - (pan.from.x - pan.by[0])) <= 2 && Math.abs(frame.y - (pan.from.y - pan.by[1])) <= 2;
}

/**
 * The top chrome has changed height since the sheet's pan (a warning answered late): the pan that would have been made
 * had it been there first, less the one already made. Returns the new record, or null to leave the map as it is.
 */
function panAgain(map, place, pan) {
  const container = map.getContainer();
  const top = chromeBottom(container);
  if (top === pan.top || container.closest('[data-map-screen]')?.dataset.readerTouched) return null;
  const frame = frameOf(map, place);
  if (!frame || !whereLeft(frame, pan)) return null;
  const by = placeSheetPan({
    point: pan.from, size: map.getSize(), cover: restingPeek(container) + pan.height, top,
  }) ?? [0, 0];
  return { ...pan, by, top };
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
 * Works the sheet's pan out again when the top chrome changes height ({@link panAgain}).
 *
 * @param {?object} map the Leaflet map
 * @param {boolean} shown a place is on the sheet
 * @param {{current: ?object}} panRef the last pan's record
 * @param {{current: ?object}} latestRef the place and the move callback
 */
function useChromePanAgain(map, shown, panRef, latestRef) {
  // The top chrome growing or shrinking under the pan. `moveend` too: a change during our own pan waits for it to land.
  useEffect(() => {
    const container = shown ? map?.getContainer?.() : null;
    if (!container || typeof map.on !== 'function' || typeof map.panBy !== 'function') return undefined;
    const lookAgain = () => {
      const was = panRef.current;
      const next = was && panAgain(map, latestRef.current.location, was);
      if (!next) return;
      panRef.current = next;
      const delta = [next.by[0] - was.by[0], next.by[1] - was.by[1]];
      if (!delta[0] && !delta[1]) return;
      latestRef.current.onProgrammaticMove?.();
      map.panBy(delta, { animate: !prefersReducedMotion() });
    };
    map.on('moveend', lookAgain);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(lookAgain) : null;
    container.parentElement?.querySelectorAll('[data-testid="wf-map-chrome-tl"]')
      .forEach((group) => observer?.observe(group));
    return () => {
      map.off('moveend', lookAgain);
      observer?.disconnect();
    };
  }, [map, shown, panRef, latestRef]);
}

/**
 * Keeps the selected place above the phone's place sheet (one-place-card-plan.md section 4): the sheet's first view is
 * measured, reported to the caller (the map's door fits and Ask's camera take it as their bottom inset), and the map is
 * panned so the place stays clear of it, once per selection ({@link usePlacePan}), and again only when the sheet's
 * growth, or the map shortening under it, covers a place that was clear at the last measure. Until the reader touches
 * the map (`MapTouchWatch`), a top chrome that changes height after that pan has it worked out again, from where the
 * place was before it.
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
  // The last pan asked for: where the place was, what moved it, and the chrome it was worked out against.
  const panRef = useRef(null);
  const offsetFor = ({ container, size, point }) => {
    const height = heightRef.current;
    const top = chromeBottom(container);
    const by = placeSheetPan({
      point, size, cover: restingPeek(container) + height, top,
    });
    panRef.current = {
      from: { x: point.x, y: point.y }, by: by ?? [0, 0], top, height,
    };
    return by;
  };
  const { attemptPan, pannedForRef } = usePlacePan(map, {
    location, locKey, offsetFor, onProgrammaticMove, flyInFlightRef, viewTakenRef,
  });

  const shown = location != null;
  const expandedRef = useRef(expanded);
  useLayoutEffect(() => { expandedRef.current = expanded; }, [expanded]);
  const latestRef = useRef(null);
  useLayoutEffect(() => { latestRef.current = { location, onHeight, onProgrammaticMove }; });

  // A new place is measured afresh: its first pan is `usePlacePan`'s own, never the growth rule below.
  useLayoutEffect(() => {
    heightRef.current = 0;
    wasRef.current = null;
    panRef.current = null;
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

  useChromePanAgain(map, shown, panRef, latestRef);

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
