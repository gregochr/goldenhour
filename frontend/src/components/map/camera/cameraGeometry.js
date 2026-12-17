import { placePanelWidth } from '../../../utils/mapCallout.js';

/**
 * How much of the map's right edge the docked place panel covers while it is open, for the camera fits to pad by
 * (map-place-panel-plan.md section 6 #8): the panel's width on this map, or 0 with none open.
 *
 * @param {object} map the Leaflet map
 * @param {boolean} open whether the panel is open
 * @returns {number} px
 */
export function panelPx(map, open) {
  if (!open) return 0;
  const size = map?.getSize?.();
  return size?.x > 0 ? placePanelWidth(size.x) : 0;
}

/**
 * Maps Leaflet zoom level to azimuth line length in km.
 * Zoomed out (zoom 7-8) → long lines; zoomed in (zoom 13+) → short lines.
 */
export const ZOOM_TO_LINE_KM = {
  7: 200, 8: 150, 9: 100, 10: 70, 11: 40, 12: 20, 13: 10, 14: 5,
};

export function lineKmForZoom(zoom) {
  const keys = Object.keys(ZOOM_TO_LINE_KM).map(Number).sort((a, b) => a - b);
  if (zoom <= keys[0]) return ZOOM_TO_LINE_KM[keys[0]];
  if (zoom >= keys[keys.length - 1]) return ZOOM_TO_LINE_KM[keys[keys.length - 1]];

  // Interpolate between two zoom levels
  const z = Math.floor(zoom);
  const nextZ = z + 1;
  if (!ZOOM_TO_LINE_KM[z] || !ZOOM_TO_LINE_KM[nextZ]) return 50;

  const frac = zoom - z;
  return ZOOM_TO_LINE_KM[z] + (ZOOM_TO_LINE_KM[nextZ] - ZOOM_TO_LINE_KM[z]) * frac;
}

/**
 * Whether Leaflet's container has no box right now (a pane mounted or kept behind the `hidden` attribute). Any view
 * move made against it computes NaN or Infinity and clamps to the map's cap: the door landed zoomed right in.
 * `panelShown` cannot say this on its own, because it starts true and only falls on the pane's first
 * ResizeObserver tick; a size-less test map (no `clientWidth`) reads as sized.
 *
 * @param {object} map the Leaflet map
 * @returns {boolean}
 */
export function containerIsUnsized(map) {
  const box = map?.getContainer?.();
  return Boolean(box && box.clientWidth === 0 && box.clientHeight === 0);
}

/**
 * Holds a view move made against a 0x0 container, and wakes it on Leaflet's own `resize`, which `invalidateSize`
 * fires once the box really changes. The returned cleanup removes the listener; a map that cannot listen is left
 * to its other triggers (nothing is held).
 *
 * @param {object} map the Leaflet map
 * @param {Function} setSizeTick the controller's tick setter, bumped on the wake
 * @returns {(Function|undefined)} the effect cleanup
 */
export function holdUntilResize(map, setSizeTick) {
  if (typeof map?.once !== 'function') return undefined;
  const wake = () => setSizeTick((n) => n + 1);
  map.once('resize', wake);
  return () => map.off?.('resize', wake);
}

/** The map event a door's fit announces once it has settled, so the docked place panel can pan its place clear again. */
export const CAMERA_FIT_EVENT = 'wf:camerafit';

/** How quiet the camera must be after a fit's last move before the fit is announced, ms. */
const FIT_SETTLE_MS = 120;
/** How long a fit may wait for a move before it is taken to have moved nothing, ms. */
const FIT_GIVE_UP_MS = 3000;

/**
 * Runs a door's fit and announces {@link CAMERA_FIT_EVENT} on the map once the camera has gone quiet after it: the
 * LAST {@code moveend} of a run of moves, not the first (a place panel's own pan may be mid-flight when the fit
 * starts, and its {@code moveend} must not stand for the fit's). A fit that moves nothing announces nothing: nothing
 * needs a second look. The place panel re-pans on it (Fell F5g), so a fit landing after a place was selected cannot
 * leave the place under a control.
 *
 * @param {object} map the Leaflet map
 * @param {Function} fit the call that moves the camera
 */
export function fitAndAnnounce(map, fit) {
  if (typeof map?.on !== 'function' || typeof map?.off !== 'function' || typeof map?.fire !== 'function') {
    fit();
    return;
  }
  let settleTimer = null;
  let giveUpTimer = null;
  const stop = () => {
    clearTimeout(settleTimer);
    clearTimeout(giveUpTimer);
    map.off('moveend', settle);
    map.off('movestart', hold);
  };
  function hold() {
    clearTimeout(settleTimer);
  }
  function settle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      stop();
      map.fire(CAMERA_FIT_EVENT);
    }, FIT_SETTLE_MS);
  }
  map.on('moveend', settle);
  map.on('movestart', hold);
  giveUpTimer = setTimeout(stop, FIT_GIVE_UP_MS);
  fit();
}

/** The zoom cap of a window door's home-and-place frame: two close points must not crop in to street level. */
export const HOME_AND_PLACE_MAX_ZOOM = 11;

/**
 * The insets of a window door's home-and-place frame, so neither point sits under the top header, the callout or the
 * phone's resting peek sheet (74px, `--psh`).
 *
 * @param {boolean} isMobile the phone layout
 * @returns {{paddingTopLeft: number[], paddingBottomRight: number[]}}
 */
export function homeAndPlacePadding(isMobile) {
  return isMobile
    ? { paddingTopLeft: [48, 90], paddingBottomRight: [48, 150] }
    : { paddingTopLeft: [80, 90], paddingBottomRight: [80, 90] };
}

/**
 * Calculates a destination lat/lon given a start point, bearing and distance.
 * Uses the spherical law of cosines (accurate enough for distances under 500km).
 *
 * @param {number} lat - Start latitude in decimal degrees.
 * @param {number} lon - Start longitude in decimal degrees.
 * @param {number} bearingDeg - Bearing in degrees clockwise from North.
 * @param {number} distanceKm - Distance in kilometres.
 * @returns {[number, number]} [lat, lon] of the destination point.
 */
export function destinationPoint(lat, lon, bearingDeg, distanceKm) {
  const R = 6371;
  const d = distanceKm / R;
  const bearing = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) +
    Math.cos(lat1) * Math.sin(d) * Math.cos(bearing),
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );

  return [lat2 * (180 / Math.PI), lon2 * (180 / Math.PI)];
}
