import { useCallback, useEffect, useRef, useState } from 'react';

/** A Leaflet move this close after the camera's own move is the camera's, not a hand (the upsell's map-move close). */
const TIDE_UPSELL_OWN_MOVE_MS = 1500;

/**
 * The map view's camera state: the fly and fit targets the doors set, the heat-fit nonce and the jump-fit
 * sequence that re-frame the camera, the in-flight flag the docked place panel waits on, and the own-move stamp
 * the tide upsell's map-move close reads. State and refs only; the controllers that act on them are in
 * `components/map/camera/`.
 *
 * @param {?string} [selectedName] the selected place's name, or null
 *
 * @returns {{
 *   flyTarget: ?object, setFlyTarget: Function, fitBoundsTarget: ?object, setFitBoundsTarget: Function,
 *   heatFitNonce: number, bumpHeatFit: Function, nextJumpFitNonce: Function,
 *   flyInFlightRef: {current: boolean}, setFlyInFlight: Function,
 *   ownCameraMoveRef: {current: number}, stampOwnCameraMove: Function,
 *   askTookViewRef: {current: ?string}, stampAskTookView: Function,
 * }}
 */
export function useMapCamera(selectedName = null) {
  const [flyTarget, setFlyTarget] = useState(null);
  const [fitBoundsTarget, setFitBoundsTarget] = useState(null);
  const [heatFitNonce, setHeatFitNonce] = useState(0);
  const bumpHeatFit = useCallback(() => setHeatFitNonce((n) => n + 1), []);
  /** Monotonic source for {@code jumpFitOverride.nonce} — a ref, not state, since bumping it is
   *  always paired with a `setJumpFitOverride` call that already triggers the re-render. */
  const jumpFitSeq = useRef(0);
  const nextJumpFitNonce = useCallback(() => {
    jumpFitSeq.current += 1;
    return jumpFitSeq.current;
  }, []);
  // True while a door's fly-to moves the camera: the docked place panel's pan waits for it (it would fight the fly).
  const flyInFlightRef = useRef(false);
  const setFlyInFlight = useCallback((flying) => { flyInFlightRef.current = flying; }, []);
  /**
   * The end of the map's own fly-to / fit-bounds move (a {@code Date.now()} stamp), written in a layout
   * effect BEFORE the controllers' passive effects move the camera; read by the tide upsell's map-move
   * close so a programmatic zoom is not mistaken for a hand.
   */
  const ownCameraMoveRef = useRef(0);
  // The map's own fly-to and fit-bounds are programmatic moves: each camera controller stamps right before it
  // moves (a move held while the pane is hidden fires later, so stamping when the target is set would expire
  // first), so the upsell's map-move close can tell their zoom from a hand's.
  const stampOwnCameraMove = useCallback(() => {
    ownCameraMoveRef.current = Date.now() + TIDE_UPSELL_OWN_MOVE_MS;
  }, []);
  /**
   * The name of the place that was selected as the Ask camera took the view, until the docked place panel has
   * counted that selection as handled: a pan back to it would take the map off the picks. Dropped when the
   * selection changes, so it never stands for another place, or for the same place opened again.
   */
  const askTookViewRef = useRef(null);
  const stampAskTookView = useCallback(() => { askTookViewRef.current = selectedName; }, [selectedName]);
  useEffect(() => {
    if (askTookViewRef.current !== selectedName) askTookViewRef.current = null;
  }, [selectedName]);
  return {
    askTookViewRef,
    stampAskTookView,
    flyTarget,
    setFlyTarget,
    fitBoundsTarget,
    setFitBoundsTarget,
    heatFitNonce,
    bumpHeatFit,
    nextJumpFitNonce,
    flyInFlightRef,
    setFlyInFlight,
    ownCameraMoveRef,
    stampOwnCameraMove,
  };
}
