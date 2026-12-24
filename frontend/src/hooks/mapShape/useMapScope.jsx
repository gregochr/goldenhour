import { useState } from 'react';
import { useMapCamera } from '../useMapCamera.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapScope({ props, selectedLocationName }) {
  const { planHandoff } = props;
  /**
   * The Map tab.s heat control, and the nonce that re-frames the camera.
   *
   * <p>Both are local to this mount, so the Plan tab.s open row and this tab cannot pull each other
   * around: plan §4.5 keeps the two tabs. questions separate — time there, space here. `heatArea`
   * frames and filters to the planning area, which is the state a reader arrives in — you do not
   * open on the whole of Britain.
   */
  const [heatArea, setHeatArea] = useState(true);
  const {
    flyTarget, setFlyTarget, fitBoundsTarget, setFitBoundsTarget, heatFitNonce, heatFitByReader, bumpHeatFit,
    forgetReaderFit, markLateArrival,
    nextJumpFitNonce, flyInFlightRef, setFlyInFlight, ownCameraMoveRef, stampOwnCameraMove,
    viewTakenRef, stampViewTaken,
  } = useMapCamera(selectedLocationName, planHandoff?.nonce ?? null);
  /** The door already waiting when this map first mounted: its fit jumps (see `FitBoundsController`'s `instant`). */
  const [mountDoorNonce] = useState(() => planHandoff?.nonce ?? null);
  /**
   * The scope segment of a SHAPED body (sub-regions S5a-2): which frame the camera was last asked for, 'picks'
   * (the allowed places' box) or 'all' (the roster's). Null until the reader presses it, so the camera opens on
   * exactly the frame it always did. <b>Camera only</b>: nothing but `heatBounds` reads it, so it moves no count,
   * no pool and not `heatArea`.
   */
  const [picksView, setPicksView] = useState(null);
  /**
   * The Regions jump list's own camera target (map-tab-v2-plan.md §3 P11) — an OVERRIDE of the
   * ordinary `heatArea`-derived bounds below, not a second `HeatBoundsController`.
   *
   * <p>Selecting a jump row fits a THIRD box `HeatBoundsController` was never built to hold: neither
   * `heat.areaBounds` nor `heat.catalogueBounds`, but one region's own. Feeding it a second,
   * independently-nonce'd controller instance risked a genuine race — jumping outside "My area" ALSO
   * flips `heatArea`, which changes the ORDINARY `heatBounds` value below and would re-arm THAT
   * controller in the very same commit, so two `fitBounds` calls would compete over one frame with
   * nothing but React's internal effect order deciding which one the reader actually sees. An
   * override sidesteps the race outright: the one controller is handed one `bounds` prop, and while
   * this is non-null it wins unconditionally. `FiltersPopover`'s own "My area"/"Everywhere"
   * segment (`onSelectScope` below) clears it on every press of its own, so a stale jump can never
   * survive the reader's own later choice to reframe by scope.
   *
   * <p>{@link clearRegionJump} is the OTHER place that clears it — the Regions list's own way back,
   * added because the scope segment and `⌂` were the only two and neither is dependably on a phone
   * (see that function, and `RegionsJump`'s class doc, for the whole finding). It carries
   * {@code restoreArea}, which the scope segment needs no equivalent of: a press THERE is the
   * reader choosing a scope outright, where a press on the reset row is undoing one this component
   * changed on their behalf.
   */
  const [jumpFitOverride, setJumpFitOverride] = useState(null);
  /** Moves with each place the reader taps: the area fit counts the view as theirs. */
  const [tappedMark, setTappedMark] = useState(0);

  return {
    bumpHeatFit, fitBoundsTarget, flyInFlightRef, flyTarget, forgetReaderFit, heatArea, heatFitByReader,
    heatFitNonce, jumpFitOverride, markLateArrival, mountDoorNonce, nextJumpFitNonce, ownCameraMoveRef,
    picksView, setFitBoundsTarget, setFlyInFlight, setFlyTarget, setHeatArea, setJumpFitOverride, setPicksView,
    setTappedMark, stampOwnCameraMove, stampViewTaken, tappedMark, viewTakenRef,
  };
}