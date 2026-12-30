import { placePanelWidth } from '../../../utils/mapCallout.js';
import { BOOK_QUERY } from '../../../utils/phoneLayout.js';
import { matchesNow } from '../../../hooks/useMediaQuery.js';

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
  return size?.x > 0 ? placePanelWidth(size.x, matchesNow(BOOK_QUERY)) : 0;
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
/**
 * Fired on the map as a later move takes the view from the one before it (the Ask camera's fit or pick, or the
 * reader's own region or area pick): a pending {@link CAMERA_FIT_EVENT} is dropped, so nothing pans back.
 */
export const VIEW_TAKEN_EVENT = 'wf:viewtaken';

/**
 * Fired on the map once a door or Find has put its own frame up: data landing later must not reframe over it. Heard by
 * {@code useViewTaken} only; {@code VIEW_TAKEN_EVENT} would also cancel the place panel's pan, which that frame needs.
 */
export const VIEW_FRAMED_EVENT = 'wf:viewframed';

/** How quiet the camera must be after a fit's last move before the fit is announced, ms. */
const FIT_SETTLE_MS = 120;
/** How long a fit may wait for a move before it is taken to have moved nothing, ms. */
const FIT_GIVE_UP_MS = 3000;

/** How many announced fits are still under way on each map. */
const fitsUnderWay = new WeakMap();

/**
 * Whether a fit {@link fitAndAnnounce} started is still moving this map: from the call until the camera has been quiet
 * after it. A pan measured against the old view must wait for it, as it waits for a fly.
 *
 * @param {object} map the Leaflet map
 * @returns {boolean}
 */
export function fitUnderWay(map) {
  return (fitsUnderWay.get(map) ?? 0) > 0;
}

/**
 * Runs a door's fit and announces {@link CAMERA_FIT_EVENT} on the map once the camera has gone quiet after it: the
 * LAST {@code moveend} of a run of moves, not the first (a place panel's own pan may be mid-flight when the fit
 * starts, and its {@code moveend} must not stand for the fit's). A fit that moves nothing announces nothing: nothing
 * needs a second look. The place panel re-pans on it (Fell F5g), so a fit landing after a place was selected cannot
 * leave the place under a control. {@link VIEW_TAKEN_EVENT} drops it: otherwise the Ask flight's own {@code moveend}
 * stood for the door fit's, and the panel panned the map off the picks.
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
    fitsUnderWay.set(map, fitsUnderWay.get(map) - 1);
    clearTimeout(settleTimer);
    clearTimeout(giveUpTimer);
    map.off('moveend', settle);
    map.off('movestart', hold);
    map.off(VIEW_TAKEN_EVENT, stop);
  };
  function hold() {
    clearTimeout(settleTimer);
    // Moving again after a `moveend` stood the give-up down: a run that never ends must still be given up on.
    giveUpTimer ??= setTimeout(stop, FIT_GIVE_UP_MS);
  }
  function settle() {
    clearTimeout(settleTimer);
    // The camera has answered, so the settle timer decides from here: a `moveend` landing just short of the give-up
    // must not be dropped by it, announcement and held pan with it.
    clearTimeout(giveUpTimer);
    giveUpTimer = null;
    settleTimer = setTimeout(() => {
      stop();
      map.fire(CAMERA_FIT_EVENT);
    }, FIT_SETTLE_MS);
  }
  map.on('moveend', settle);
  map.on('movestart', hold);
  map.on(VIEW_TAKEN_EVENT, stop);
  giveUpTimer = setTimeout(stop, FIT_GIVE_UP_MS);
  fitsUnderWay.set(map, (fitsUnderWay.get(map) ?? 0) + 1);
  fit();
}

/** The zoom cap of a window door's home-and-place frame: two close points must not crop in to street level. */
export const HOME_AND_PLACE_MAX_ZOOM = 11;

/**
 * The insets of a window door's home-and-place frame, so neither point sits under the top header, the phone's place
 * sheet or its resting peek bar (74px, `--psh`).
 *
 * @param {boolean} isMobile the phone layout
 * @param {number} [cover] what the phone's place sheet covers of the frame's bottom, peek bar included
 * @param {number} [frameHeight] the map frame's height, px
 * @returns {{paddingTopLeft: number[], paddingBottomRight: number[]}}
 */
export function homeAndPlacePadding(isMobile, cover = 0, frameHeight = 0) {
  // Never so much that the two points have no room left between it and the top inset.
  const bottom = Math.max(150, Math.min(cover + 24, frameHeight - 150));
  return isMobile
    ? { paddingTopLeft: [48, 90], paddingBottomRight: [48, bottom] }
    : { paddingTopLeft: [80, 90], paddingBottomRight: [80, 90] };
}

/** Below the chrome's foot: a place label stands about 35px above its point, and the chrome is padded 5px. */
const UNDER_CHROME_PX = 44;
/** The least height left between the insets for the places themselves, however tall the chrome stands. */
const MIN_PLACES_PX = 90;

/**
 * The top inset of a phone's show-all frame once the chrome over the map's top is measured: under its foot, so no place
 * sits behind the weather warnings, never less than the fixed inset and never so much that the places have no room.
 *
 * @param {object} input the fixed top and bottom insets, the chrome's foot and the frame's height, all px
 * @returns {number}
 */
export function topUnderChrome({ top, bottom, chromeFoot, frameHeight }) {
  if (!(chromeFoot > 0) || !(frameHeight > 0)) return top;
  return Math.max(top, Math.min(Math.round(chromeFoot) + UNDER_CHROME_PX, frameHeight - bottom - MIN_PLACES_PX));
}

/**
 * Where the top-left chrome group ends, from the map frame's top: the box {@code useChromeTlHeight} publishes, warnings
 * row and all. 0 where there is none, or it is hidden.
 *
 * @param {object} map the Leaflet map
 * @returns {number}
 */
export function chromeFootOf(map) {
  const chrome = map.getContainer?.()?.parentElement?.querySelector('[data-testid="wf-map-chrome-tl"]');
  return chrome?.offsetHeight > 0 ? chrome.offsetTop + chrome.offsetHeight : 0;
}

/**
 * Calculates a destination lat/lon given a start point, bearing and distance.
 * The exact great-circle formula on a spherical Earth of radius 6371 km, good at any distance.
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

/** The sun line's length: further than a wide screen reaches at about zoom 7 at UK latitudes, so it leaves the map. */
const SUN_LINE_KM = 2500;
/** The spacing of the points sampled along the sun line. */
const SUN_LINE_STEP_KM = 25;

/**
 * The sunrise or sunset line from a place: the place, then points every {@link SUN_LINE_STEP_KM} along the great
 * circle leaving it on `bearingDeg`, out to {@link SUN_LINE_KM}.
 *
 * <p>Why sample: Leaflet joins two points with a straight Mercator segment, and over this distance the segment to
 * the far endpoint would leave the place many degrees off the served azimuth. The sampled path leaves on it.
 * Longitude stays continuous for any UK start (the antimeridian is out of reach).
 *
 * @param {number} lat - Place latitude in decimal degrees.
 * @param {number} lon - Place longitude in decimal degrees.
 * @param {number} bearingDeg - The sun's azimuth, degrees clockwise from North.
 * @returns {Array<[number, number]>} [lat, lon] points, starting at the place.
 */
export function sunLinePoints(lat, lon, bearingDeg) {
  const points = [[lat, lon]];
  for (let km = SUN_LINE_STEP_KM; km <= SUN_LINE_KM; km += SUN_LINE_STEP_KM) {
    points.push(destinationPoint(lat, lon, bearingDeg, km));
  }
  return points;
}

/**
 * The frame of a door whose places must all be seen: clear of the controls over the map's top and bottom, as a share of
 * the frame so that a short one (a phone turned sideways) is not all inset and zoomed out past its own labels.
 *
 * @param {boolean} isMobile the phone layout
 * @param {number} frameHeight the map frame's height, px (0 while unmeasured)
 * @returns {{paddingTopLeft: number[], paddingBottomRight: number[], maxZoom: number}}
 */
export function showAllFrame(isMobile, frameHeight) {
  const height = frameHeight > 0 ? frameHeight : 600;
  const side = isMobile ? 56 : 80;
  const top = Math.round(Math.min(70, height * 0.2));
  // On a phone the resting bar (74px) lies over the frame's foot.
  const bottom = Math.round(isMobile ? Math.min(110, height * 0.3) : Math.min(60, height * 0.2));
  return { paddingTopLeft: [side, top], paddingBottomRight: [side, bottom], maxZoom: HOME_AND_PLACE_MAX_ZOOM };
}
