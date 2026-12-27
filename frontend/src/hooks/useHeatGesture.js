import { useCallback, useEffect } from 'react';
import L from 'leaflet';
import { gestureTransform } from '../utils/heatGesture.js';
import { viewKey } from '../utils/heatLayerPaint.js';

/**
 * The Leaflet host's answer to the map moving: what each map event does to the drawn bitmap.
 *
 * @param {object} options
 * @param {object} options.map the Leaflet map
 * @param {{current: ?object}} options.drawnRef what the last completed paint is registered to ({@code placeBitmap})
 * @param {Function} options.repaint the canvas host's throttled repaint
 * @param {Function} options.repaintNow the canvas host's un-throttled repaint
 * @param {{invalidate: Function}} options.landMask the clip's cache
 */
export function useHeatGesture({
  map, drawnRef, repaint, repaintNow, landMask,
}) {
  /**
   * The settle, deduped on the VIEW rather than on the tick.
   *
   * <p>⚠️ Leaflet's {@code _moveEnd} fires {@code zoomend} and then {@code moveend} synchronously on
   * every zoom, and §4.5 binds the un-throttled repaint to both — so a plain binding paints the same
   * picture twice at the end of every zoom gesture, which is exactly what {@code repaintNow}'s
   * cancelled frame exists to prevent one frame later.
   *
   * <p>The fix has to key on the view and not on the tick. A same-tick latch was tried and is a
   * correctness bug rather than an optimisation: it also swallows a settle for a view that HAS
   * moved, and a map driven through several zooms inside one task then keeps the fade it computed
   * for the first of them. That was measured in a browser, not reasoned about.
   *
   * <p>P4b: the key is compared with the view the BITMAP was drawn at ({@code drawnRef.current.view},
   * written by {@code paint}), not with the last settled view. Pans no longer repaint, so those two
   * can differ (drag away, a hook-driven repaint mid-drag, drag back to the settled view); and a
   * bitmap carrying a gesture transform always needs repainting. The first settle of a
   * zoomend+moveend pair paints, which updates the drawn view, so the second skips.
   */
  const settle = useCallback(() => {
    if (typeof map?.getCenter !== 'function') return;
    const d = drawnRef.current;
    if (d && !d.transformed && viewKey(map) === d.view) return;
    repaintNow();
  }, [map, drawnRef, repaintNow]);

  /**
   * The gesture rule (performance review F17 / P4b, owner decision D7): `move` and `zoom` do not
   * redraw the field. `drawTiles` costs more than a frame on a phone, and the canvas already rides
   * the map pane's translate, so:
   * <ul>
   *   <li>a pure pan (zoom equal to the zoom drawn) does nothing — the bitmap stays correctly
   *       placed and only the newly revealed edge is blank until {@code moveend}/{@code zoomend};</li>
   *   <li>a zoom at another zoom (pinch, fly) re-registers the existing bitmap with a transform
   *       instead of redrawing it; the next paint resets it. Its fade and marker handover keep the
   *       last painted values until the settle;</li>
   *   <li>before any paint there is nothing to move, so the throttled repaint runs as before.</li>
   * </ul>
   * {@code viewreset} and {@code resize} still repaint; the pane stays {@code leaflet-zoom-hide}
   * for {@code zoomanim}.
   */
  const onGesture = useCallback(() => {
    const d = drawnRef.current;
    if (!d?.topLeft || typeof map?.getZoom !== 'function') { repaint(); return; }
    if (typeof map.latLngToLayerPoint !== 'function' || !L.DomUtil?.setTransform) { repaint(); return; }
    const zoom = map.getZoom();
    const p = map.latLngToLayerPoint(d.topLeft);
    // Leaflet moves the map pane on a drag (the corner's layer point is unchanged), but on a pinch
    // or fly frame it moves the PIXEL ORIGIN instead — even at exactly the drawn zoom (scale 1,
    // pure midpoint shift). So "nothing to do" needs all three: same zoom, same layer point, no
    // transform already outstanding.
    if (zoom === d.zoom && !d.transformed && p.x === d.pos.x && p.y === d.pos.y) return;
    const { offset, scale } = gestureTransform(d.zoom, zoom, p);
    // `transform-origin` defaults to the centre; the maths scales about the top-left corner.
    d.canvas.style.transformOrigin = '0 0';
    L.DomUtil.setTransform(d.canvas, offset, scale);
    d.transformed = true;
  }, [map, drawnRef, repaint]);

  useEffect(() => {
    if (typeof map?.on !== 'function') return undefined;
    // The land mask is cached on zoom alone, so a genuine zoom change already busts it on the
    // next `get()` — this is belt-and-braces, not load-bearing. map-tab-v2-plan.md §3 P4 names
    // both triggers explicitly, and `map.project` (what the cache is built from) does not depend
    // on the container at all, so a resize invalidation costs one Path2D rebuild against a
    // mistake, never a correctness fix.
    const invalidateMask = () => landMask.invalidate();
    map.on('move zoom', onGesture);
    map.on('viewreset resize', repaint);
    map.on('moveend zoomend', settle);
    map.on('zoomend resize', invalidateMask);
    return () => {
      map.off('move zoom', onGesture);
      map.off('viewreset resize', repaint);
      map.off('moveend zoomend', settle);
      map.off('zoomend resize', invalidateMask);
    };
  }, [map, repaint, onGesture, settle, landMask]);
}
