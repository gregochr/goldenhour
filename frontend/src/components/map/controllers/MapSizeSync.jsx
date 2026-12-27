import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';

/**
 * Keeps Leaflet's idea of its own size in step with a container whose height is animating.
 *
 * <p>Leaflet caches the container size and only recomputes it on `invalidateSize`, so without this
 * the tiles keep the old geometry: grey bands at the bottom on a grow, and a centre that has
 * silently moved on a shrink. Polled across the transition rather than fired once at the end,
 * because a single call at `transitionend` leaves the map wrong for the whole transition the user
 * is watching. (It was written for the retired Plan-tab overlay's animated filter drawer; the Map
 * pane's `resizeNonce` is its one caller now.)
 *
 * <p><b>The Map pane needs it for a different reason.</b> Its panel is hidden with
 * `display: none` rather than unmounted, so a viewport change while the reader is on another tab
 * — a phone rotating, most obviously — leaves Leaflet holding a size for a container that no
 * longer has it, and the map paints grey on return. That pane bumps `resizeNonce` from a
 * `ResizeObserver`; the sync runs unconditionally.
 */
export default function MapSizeSync({ trigger }) {
  const map = useMap();
  useEffect(() => {
    if (typeof map?.invalidateSize !== 'function') return undefined;
    const tick = setInterval(() => map.invalidateSize({ animate: false }), 60);
    const stop = setTimeout(() => clearInterval(tick), 340);
    return () => { clearInterval(tick); clearTimeout(stop); };
  }, [map, trigger]);
  return null;
}

MapSizeSync.propTypes = {
  trigger: PropTypes.any,
};
