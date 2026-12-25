import { useCallback, useEffect, useRef } from 'react';
import { CAMERA_FIT_EVENT, fitUnderWay } from '../components/map/camera/cameraGeometry.js';
import { prefersReducedMotion } from '../utils/askCamera.js';

/** Whether the map has the three methods a pan needs (a stubbed or torn-down map may not). */
function canPan(map) {
  return typeof map?.panBy === 'function' && typeof map?.getSize === 'function'
    && typeof map?.latLngToContainerPoint === 'function';
}

/** Ask took the view while this place was selected: the selection is handled, and a later one pans as ever. */
function handOverToAsk(latest, pannedForRef) {
  if (latest.viewTakenRef?.current !== latest.location.name) return;
  latest.viewTakenRef.current = null;
  pannedForRef.current = latest.locKey;
}

/**
 * "On open": keep the view, pan only if the selected place would be hidden, shared by the docked place panel and the
 * phone's place sheet (map-place-panel-plan.md K1; one-place-card-plan.md section 4). ONCE per new selection, run as soon
 * as the pane is real: a place selected while the pane was hidden (a zero-width container) or while a door's fly was
 * still under way waits for the map's next {@code moveend} or {@code resize}, or the container showing, and pans then. A
 * door's fit still under way is waited for, and one that lands after the place was selected moves the camera under it,
 * so {@code CAMERA_FIT_EVENT} looks again.
 *
 * <p>Where the place must end up is the caller's business: {@code offsetFor} is read at the moment of the pan and
 * returns the offset for {@code map.panBy}, or null to stay put.
 *
 * @param {?object} map the Leaflet map
 * @param {object} args
 * @param {?{lat: number, lon: number, name: string}} args.location the selected place, or null
 * @param {?*} args.locKey its id (or name), the once-per-selection key
 * @param {function(object): ?[number, number]} args.offsetFor given the map's container and size, the pan offset
 * @param {?function(): void} [args.onProgrammaticMove] called just before the camera moves
 * @param {?{current: boolean}} [args.flyInFlightRef] true while a door's fly-to moves the camera: the pan waits
 * @param {?{current: ?string}} [args.viewTakenRef] the place selected as the Ask camera took the view: not panned to
 * @returns {{attemptPan: function(): void, pannedForRef: {current: *}, holdUntilRef: {current: number}}} a caller
 *          that must look again clears {@code pannedForRef} and calls {@code attemptPan}; {@code holdUntilRef} is a
 *          {@code Date.now()} time before which no pan runs
 */
export function usePlacePan(map, {
  location, locKey, offsetFor, onProgrammaticMove = null, flyInFlightRef = null, viewTakenRef = null,
}) {
  const latestRef = useRef(null);
  useEffect(() => {
    latestRef.current = {
      location, locKey, offsetFor, onProgrammaticMove, flyInFlightRef, viewTakenRef,
    };
  });
  const pannedForRef = useRef(null);
  // No pan until this time: a surface whose resize is still settling.
  const holdUntilRef = useRef(0);
  const attemptPan = useCallback(() => {
    const latest = latestRef.current;
    if (!latest?.location) return;
    handOverToAsk(latest, pannedForRef);
    if (pannedForRef.current === latest.locKey) return;
    const container = map?.getContainer?.();
    if (!container || !container.offsetWidth || Date.now() < holdUntilRef.current || !canPan(map)) return;
    // A door's fly is still moving the camera: panning now would fight it. Its `moveend` brings us back.
    if (latest.flyInFlightRef?.current) return;
    // So is a fit that has not been announced: the offset would be measured against the view it is leaving, and land on
    // the one it arrives at. Its `CAMERA_FIT_EVENT` brings us back.
    if (fitUnderWay(map)) return;
    pannedForRef.current = latest.locKey;
    const offset = latest.offsetFor({
      container,
      size: map.getSize(),
      point: map.latLngToContainerPoint([latest.location.lat, latest.location.lon]),
    });
    if (!offset) return;
    latest.onProgrammaticMove?.();
    map.panBy(offset, { animate: !prefersReducedMotion() });
  }, [map]);
  useEffect(() => {
    if (!location) pannedForRef.current = null;
    else attemptPan();
  }, [locKey, location, attemptPan]);
  useEffect(() => {
    if (typeof map?.on !== 'function') return undefined;
    // After every handler of this `moveend` has run (a fly's own clears its in-flight flag), not during it.
    const later = () => queueMicrotask(attemptPan);
    map.on('moveend resize', later);
    // A door's fit that lands after the place was selected moves the camera under it: look again once it settles.
    const afterFit = () => {
      pannedForRef.current = null;
      later();
    };
    map.on(CAMERA_FIT_EVENT, afterFit);
    const container = map.getContainer?.();
    const observer = typeof ResizeObserver === 'function' && container ? new ResizeObserver(later) : null;
    observer?.observe(container);
    return () => {
      map.off('moveend resize', later);
      map.off(CAMERA_FIT_EVENT, afterFit);
      observer?.disconnect();
    };
  }, [map, attemptPan]);
  return { attemptPan, pannedForRef, holdUntilRef };
}
