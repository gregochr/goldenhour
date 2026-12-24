import { useCallback, useRef, useState } from 'react';
import { tideViewSignature } from '../../utils/mapTideFit.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useTideBounds() {
  /**
   * The TAB's own viewport, as the raw Leaflet `LatLngBounds` object, not a plain
   * `[south, west, north, east]` array. `mapTideFit.stripModel` needs a real {@code pad}/{@code contains} pair (tide-window-plan.md
   * §1 #8: "no `bounds.pad()` existed anywhere in this codebase before this increment"), which
   * Leaflet's own object already supplies — converting to and back from a plain array would only
   * lose that.
   *
   * <p>⚠️ <b>Held in a ref; only its DERIVED answers are state</b> (performance-review-2026-10 P4d, F19).
   * {@code BoundsTracker} reports on every {@code moveend}/{@code zoomend}, and a plain state here
   * re-rendered all of {@code MapView} on each one. Three readers need the viewport: the tide strip, the
   * phone tide-cue gate ({@code hasCoastalInViewForCues}) and the peek pulse's seed. Each needs only what
   * {@code tideViewSignature} captures (whether the gate pool has a coastal place in view, and which strip
   * places are), so {@code handleTideBounds} stores the raw bounds in the ref and bumps
   * {@code tideBoundsVersion} only when that signature differs from the one the last render drew. The
   * first report always bumps (the signature ref starts null), which is the seed the pulse needs. A render
   * for any other reason reads the latest ref, so nothing is ever stale: an unchanged signature means the
   * same answers. The ref pair is refreshed by the effect beside {@code labelSpots}.
   */
  const tideBoundsRef = useRef(null);
  const tideRenderedSigRef = useRef(null);
  const tidePoolsRef = useRef(null);
  const [tideBoundsVersion, setTideBoundsVersion] = useState(0);
  const handleTideBounds = useCallback((b) => {
    tideBoundsRef.current = b;
    const pools = tidePoolsRef.current;
    const drawn = tideRenderedSigRef.current;
    if (pools != null && drawn != null && drawn === tideViewSignature(b, pools.gatePool, pools.stripPool)) return;
    setTideBoundsVersion((v) => v + 1);
  }, []);

  return { handleTideBounds, tideBoundsRef, tideBoundsVersion, tidePoolsRef, tideRenderedSigRef };
}