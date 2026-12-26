import { useEffect, useLayoutEffect, useRef } from 'react';
import { useHeatCanvas } from './useHeatCanvas.js';
import { useIsMobile } from './useIsMobile.js';

/**
 * The strip's own measurement floor, handed to {@link useHeatCanvas}.
 *
 * <p><b>26, not 21, and the extra five pixels are the height gate.</b> {@code drawGeo} tests BOTH
 * dimensions ({@code !(w > 20) || !(h > 20)}) while this measures width alone, and the height is
 * {@code width × frameAspect} with the aspect floored at {@link THUMB_ASPECT_MIN}. At a width just
 * above the floor the measurement passes, the height lands at 20 or below, and {@code drawGeo}
 * declines with the retry budget already spent — a permanently blank canvas from a gate the retry
 * cannot see.
 *
 * <p>⚠️ <b>It is derived from the aspect floor and MOVED WITH IT.</b> At P2's floor of 0.85 it was
 * 25; the v3 clamp is 0.78, where 25 × 0.78 = 19.5 and the height gate fires. The derivation is
 * {@code ceil(20 / aspectFloor)} = {@code ceil(25.64)} = <b>26</b> — and it works because the hook's
 * own test is STRICT ({@code !(width > minPx)}), so the smallest width that ever reaches
 * {@code drawGeo} is 27 and {@code round(27 × 0.78) = 21 > 20}. Anyone re-tuning
 * {@link THUMB_ASPECT_MIN} must re-derive this in the same edit.
 *
 * <p>Unreachable at any supported viewport (a 26px cell needs a ~120px container), so it closes a
 * latent mismatch rather than a live defect. The hook carries the general form of the rule as well
 * ({@code MIN_CANVAS_PX}); this constant is what makes it unreachable here, and is the boundary
 * the strip's own tests pin.
 */
const MIN_THUMB_PX = 26;

/** The strip's canvas host and its two extra repaints. Their effects stay in this one file, after the canvas hook's. */
export function useHeatStripPaint({
  cards, measureKey, frameAspect, paint, quietDates, quietOpen,
}) {
  const {
    attachFrame, canvasRef, geoFailed, repaintNow,
  } = useHeatCanvas({
    enabled: cards.some((card) => !card.away),
    // The first PLACED card's well is the GATE's measured box — see `paint` for why it is no longer
    // the width every canvas is drawn at.
    measureKey,
    aspect: frameAspect,
    minPx: MIN_THUMB_PX,
    paint,
  });

  // The row-rails restructure (matrix-axis plan §6, D3): one structure for a tablet/desktop reader
  // (day tiles + two rails, both sticky), the phone's own single day-major grid for the other. The
  // same 639px query the phone CSS block already keys on, so the JS branch and the CSS flip
  // together — see `useIsMobile`'s own doc.
  const isMobile = useIsMobile();

  /**
   * Forces a repaint on the branch flip itself, rather than depending on the resize/RO events that
   * ordinarily accompany a viewport crossing (the risk §2 already names, and its own sanctioned
   * fix — "bumping the observer nonce on branch change" — rather than a rewrite of the hook).
   *
   * <p>{@code useHeatCanvas}'s paint effect re-runs only on ITS OWN nonces (a resize/RO observation,
   * or the vendored coastline resolving) — neither of which {@code isMobile} toggling is guaranteed
   * to produce. An ordinary drag across 639px keeps firing further resize events after the branch
   * swaps, which self-correct it; but a single, discrete jump (a window-manager snap, the last
   * settled resize of a gesture landing exactly at the boundary) can leave the freshly-mounted
   * canvases of the NEW branch blank — {@code attachFrame} re-seeds `lastSizeRef` to the new
   * container's current box on attach, so even that container's first `ResizeObserver` callback
   * reads as "unchanged" and skips the repaint it would otherwise deliver.
   *
   * <p>Skipped on the FIRST commit: the hook's own mount effect already paints the initial branch,
   * and calling {@code repaintNow} again immediately would be the doubled first paint {@code useHeatCanvas}'s
   * other guards (`alreadyLoaded`, the seeded `lastSizeRef`) exist to avoid.
   */
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    repaintNow();
  }, [isMobile, repaintNow]);

  // Opening a fold (or a day ceasing to be quiet) gives its hidden cards a layout box for the first time: repaint them,
  // since the hook's own repaint triggers compare only the frame's width. Not on the first commit (the mount paints).
  const quietKey = [...quietDates].sort((a, b) => a.localeCompare(b)).join('|');
  const quietPaintedRef = useRef(false);
  useLayoutEffect(() => {
    if (!quietPaintedRef.current) {
      quietPaintedRef.current = true;
      return;
    }
    repaintNow();
  }, [quietOpen, quietKey, repaintNow]);

  return {
    attachFrame, canvasRef, geoFailed, isMobile, quietKey,
  };
}
