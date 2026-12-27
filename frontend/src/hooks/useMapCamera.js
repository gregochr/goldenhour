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
 * @param {?number} [doorNonce] the last map door's handoff nonce, or null
 *
 * @returns {{
 *   flyTarget: ?object, setFlyTarget: Function, fitBoundsTarget: ?object, setFitBoundsTarget: Function,
 *   heatFitNonce: number, heatFitByReader: boolean, bumpHeatFit: Function, forgetReaderFit: Function,
 *   nextJumpFitNonce: Function,
 *   flyInFlightRef: {current: boolean}, setFlyInFlight: Function,
 *   ownCameraMoveRef: {current: number}, stampOwnCameraMove: Function,
 *   viewTakenRef: {current: ?string}, stampViewTaken: Function, markLateArrival: Function,
 * }}
 */
export function useMapCamera(selectedName = null, doorNonce = null) {
  const [flyTarget, setFlyTarget] = useState(null);
  const [fitBoundsTarget, setFitBoundsTarget] = useState(null);
  // The heat fit's nonce, and whether the reader's own press asked for it (the default): such a fit is announced to
  // nobody, where a door's is. A door passes false.
  const [heatFit, setHeatFit] = useState({ nonce: 0, byReader: false });
  const bumpHeatFit = useCallback((byReader = true) => setHeatFit((fit) => ({ nonce: fit.nonce + 1, byReader })), []);
  /** A door that refits nothing of its own: what follows is not the reader's press. */
  const forgetReaderFit = useCallback(
    () => setHeatFit((fit) => (fit.byReader ? { ...fit, byReader: false } : fit)),
    [],
  );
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
   * The name of the place that was selected as a later move took the view, until the docked place panel has
   * counted that selection as handled: a pan back to it would take the map off the picks. Dropped when the
   * selection changes, so it never stands for another place, or for the same place opened again.
   */
  const viewTakenRef = useRef(null);
  const takenForDoorRef = useRef(null);
  const stampViewTaken = useCallback(() => {
    viewTakenRef.current = selectedName;
    takenForDoorRef.current = doorNonce;
  }, [selectedName, doorNonce]);
  /**
   * A door's own selection made late (the best bet on arrival, once the window's card lands): if the view was taken
   * since that door, the place is selected but not panned to.
   */
  const markLateArrival = useCallback((name) => {
    if (takenForDoorRef.current === doorNonce) viewTakenRef.current = name;
  }, [doorNonce]);
  useEffect(() => {
    if (viewTakenRef.current !== selectedName) viewTakenRef.current = null;
  }, [selectedName]);
  return {
    viewTakenRef,
    stampViewTaken,
    markLateArrival,
    flyTarget,
    setFlyTarget,
    fitBoundsTarget,
    setFitBoundsTarget,
    heatFitNonce: heatFit.nonce,
    heatFitByReader: heatFit.byReader,
    bumpHeatFit,
    forgetReaderFit,
    nextJumpFitNonce,
    flyInFlightRef,
    setFlyInFlight,
    ownCameraMoveRef,
    stampOwnCameraMove,
  };
}
