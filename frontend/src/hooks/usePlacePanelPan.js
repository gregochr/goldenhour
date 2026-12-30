import { useEffect, useRef } from 'react';
import { placePanelPan, placePanelWidth } from '../utils/mapCallout.js';
import { controlObstacles } from '../utils/placePanelObstacles.js';
import { usePlacePan } from './usePlacePan.js';
import { matchesNow } from './useMediaQuery.js';
import { BOOK_QUERY } from '../utils/phoneLayout.js';

/** How long after a stacked panel returns to the map's edge the dock's resize is given to settle before the pan, ms. */
const DOCK_SETTLE_MS = 300;

/**
 * The docked place panel's pan: "on open" keep the view and move only if the place would be hidden
 * ({@code usePlacePan}, shared with the phone's sheet), and once more when the panel comes back to the map's edge.
 *
 * @param {object} map the Leaflet map
 * @param {object} args
 * @param {?object} args.location the selected place, or null
 * @param {?*} args.locKey its once-per-selection key
 * @param {boolean} args.stacked the panel is over Ask, not over the map
 * @param {?Function} [args.onProgrammaticMove] called just before the camera moves
 * @param {?{current: boolean}} [args.flyInFlightRef] true while a door's fly-to moves the camera
 * @param {?{current: ?string}} [args.viewTakenRef] the place selected as the Ask camera took the view
 */
export function usePlacePanelPan(map, {
  location, locKey, stacked, onProgrammaticMove, flyInFlightRef, viewTakenRef,
}) {
  // "On open": keep the view, pan only if the place would be hidden (`usePlacePan`, shared with the phone's sheet).
  const offsetFor = ({ container, size, point: at }) => {
    // Stacked over Ask, the panel is not over the map at all: the clear area is the whole map, and the controls rest
    // where they always do.
    const panelWidth = stacked ? 0 : placePanelWidth(size.x, matchesNow(BOOK_QUERY));
    return placePanelPan({
      point: at, size, panelWidth, obstacles: controlObstacles(container, size, panelWidth),
    });
  };
  const { attemptPan, pannedForRef, holdUntilRef } = usePlacePan(map, {
    location, locKey, offsetFor, onProgrammaticMove, flyInFlightRef, viewTakenRef,
  });

  // Stacked → the map's edge (Ask closed, or the docked guide took its column): the place is panned clear of the panel
  // once, after the dock's resize has settled. The other way (the map keeps its whole width) never pans.
  const wasStackedRef = useRef(stacked);
  useEffect(() => {
    const was = wasStackedRef.current;
    wasStackedRef.current = stacked;
    if (!was || stacked) return undefined;
    pannedForRef.current = null;
    holdUntilRef.current = Date.now() + DOCK_SETTLE_MS;
    const timer = setTimeout(attemptPan, DOCK_SETTLE_MS + 20);
    return () => clearTimeout(timer);
  }, [stacked, attemptPan, pannedForRef, holdUntilRef]);
}
