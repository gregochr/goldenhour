import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';

/**
 * Moves Leaflet's OWN zoom control to a different corner after mount — the design's `+ − ⌂`
 * bottom-right (map-tab-v2-plan.md §3 P7's chrome enumeration), stacked above the (also
 * bottom-right) `CentreOnHomeControl`.
 *
 * <p>Imperative repositioning rather than react-leaflet's documented `zoomControl={false}` +
 * `<ZoomControl position="bottomright" />` swap — deliberately, because that swap changes the
 * COMPONENT the zoom control renders through, and every one of the eighteen test files in this
 * suite that mocks `react-leaflet` mocks it down to the handful of exports each one actually
 * uses; none exports `ZoomControl`. Adding it to the JSX tree would have broken all eighteen for
 * a corner that changes on one mount. `map.zoomControl` is the real Leaflet `Map`'s own reference
 * to the control its `zoomControl: true` construction option already created (`L.Control.Zoom`'s
 * init hook sets it), and `.setPosition` is Leaflet's own public API for moving an existing
 * control between corners — so this needs no new import from `react-leaflet` and touches no mock.
 *
 * <p>Guarded with optional chaining throughout: the JSDOM test harness's `useMap()` stubs return a
 * plain object with only the methods each file happens to need, so `map.zoomControl` is usually
 * `undefined` there — exactly like `CentreOnHomeControl`'s own guard on
 * `L.Control` (`controllers/CentreOnHomeControl.jsx`), and for the identical reason.
 */
export default function ZoomControlPositioner({ position }) {
  const map = useMap();
  useEffect(() => {
    map?.zoomControl?.setPosition?.(position);
  }, [map, position]);
  return null;
}

ZoomControlPositioner.propTypes = {
  position: PropTypes.string.isRequired,
};
