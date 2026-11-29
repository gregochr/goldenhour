import {
  useCallback, useEffect, useLayoutEffect, useRef,
} from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import { placePanelPan, placePanelWidth } from '../../utils/mapCallout.js';
import { prefersReducedMotion } from '../../utils/askCamera.js';
import { subjectWordsOf } from '../../utils/locationTypes.js';
import FavouriteToggle, { FavouriteUpsell, useFavouriteUpsell } from '../shared/FavouriteToggle.jsx';
import { usePlaceBodyState } from '../../hooks/usePlaceBodyState.js';
import { useMapPoint } from '../../hooks/useMapPoint.js';
import MapPlaceBody, { placeCardPropTypes } from './MapPlaceBody.jsx';

/** "Zoom to it" floors the zoom rather than merely flying to the point (README section 7 actions). */
const ZOOM_TO_FLOOR = 12.6;

/**
 * The right-hand controls a selected place must not be left under, by the selector that finds each (queried from the
 * map's chrome root) and the {@code right} offset the stylesheet gives it BEFORE the panel opens. Leaflet's own corner
 * is queried from its container and has none. While the panel is open each sits {@code panelWidth} further left.
 */
const OBSTACLES = [['[data-testid="wf-map-chrome-tr"]', 8], ['[data-testid="photocast-scored-legend"]', 54]];
const LEAFLET_CORNER_SELECTOR = '.leaflet-bottom.leaflet-right';

/**
 * The obstacle rects for {@link placePanelPan}: the right-hand controls, container-relative, at the position they
 * REST in once the panel is open. That is computed, never measured: a control's live rect is mid-slide for 350ms after
 * the panel opens (and a second place picked inside that window would read it half-way), so each rect takes its width
 * and its vertical extent from the live box (neither transitions) and its horizontal place from the stylesheet's own
 * {@code right} offset plus the panel's width.
 *
 * @param {HTMLElement} container the Leaflet container
 * @param {{x: number, y: number}} size the container's size
 * @param {number} panelWidth the panel's width, px
 * @returns {Array<{left: number, top: number, right: number, bottom: number}>}
 */
function controlObstacles(container, size, panelWidth) {
  const parent = container.parentElement;
  const origin = container.getBoundingClientRect();
  const found = [
    ...OBSTACLES.flatMap(([selector, base]) => [...(parent ? parent.querySelectorAll(selector) : [])]
      .map((el) => [el, base])),
    ...[...container.querySelectorAll(LEAFLET_CORNER_SELECTOR)].map((el) => [el, 0]),
  ];
  return found
    .map(([el, base]) => [el.getBoundingClientRect(), base])
    .filter(([r]) => r.width > 1 && r.height > 1)
    .map(([r, base]) => {
      const right = size.x - base - panelWidth;
      return {
        left: right - r.width, right, top: r.top - origin.top, bottom: r.bottom - origin.top,
      };
    });
}

/**
 * The Map view's place card on every width that is not the phone: a panel docked to the map's right edge, full
 * height, 384px (never more than half the map), carrying the whole write-up (map-place-panel-plan.md K1 to K4). The
 * phone keeps the floating {@code MapCallout} above its peek sheet.
 *
 * <p><b>Not modal.</b> It is a labelled {@code role="group"} the map and its controls stay usable beside. It is not a
 * Back layer (it never was), and Escape and the close button both go through the caller's {@code onClose}. Selecting
 * another marker swaps the content: the panel stays mounted, keeps its shell, and the body scrolls back to the top.
 *
 * <p><b>The view is kept; the map pans only if it must.</b> Once per newly selected place (keyed on its id, as the
 * card's own pan always was), {@link placePanelPan} asks whether the point sits in the clear area (not under the
 * panel, the right-hand controls, or within 60px of an edge) and, if not, the map pans it to the middle of that area.
 * Never on a re-render, a resize or a close. Each pan stamps the caller's {@code onProgrammaticMove}, so the tide
 * upsell does not read it as a hand.
 *
 * <p>The ring is the shared {@code useMapPoint} projection, re-keyed per place so its two pulses restart. The pan and
 * the ring live here rather than in whatever the panel is portalled into.
 *
 * @param {object} props the same props as {@code MapCallout}, plus the below
 * @param {?Function} [props.onProgrammaticMove] called just before this panel moves the camera
 * @param {?{current: boolean}} [props.flyInFlightRef] true while a door's fly-to is moving the camera: the pan waits
 */
export default function MapPlacePanel(props) {
  const {
    location, event = null, dayMode = false, userRole = null, ratings = null, slotIndex = null, scoreIndex = null,
    onOpenInPlan = null, onClose = null, onProgrammaticMove = null, flyInFlightRef = null,
  } = props;
  const map = useMap();
  const favouriteUpsell = useFavouriteUpsell();
  const state = usePlaceBodyState({
    location, event, userRole, ratings, slotIndex, scoreIndex,
  });
  const { locKey, isHide } = state;
  const closeRef = useRef(null);
  const scrollRef = useRef(null);
  const point = useMapPoint(map, location?.lat ?? null, location?.lon ?? null);

  // The body shows the new place from its top, not wherever the last one was scrolled to.
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [locKey]);

  // "On open": keep the view, pan only if the place would be hidden. ONCE per new selection, run as soon as the pane is
  // real: a place selected while the pane was hidden (a zero-width container) or while a door's fly was still under
  // way waits for the map's next `moveend` or `resize`, or the container showing, and pans then.
  const latestRef = useRef(null);
  useEffect(() => {
    latestRef.current = {
      location, locKey, onProgrammaticMove, flyInFlightRef,
    };
  });
  const pannedForRef = useRef(null);
  const attemptPan = useCallback(() => {
    const latest = latestRef.current;
    if (!latest?.location || pannedForRef.current === latest.locKey) return;
    const container = map?.getContainer?.();
    if (!container || !container.offsetWidth) return;
    if (typeof map?.panBy !== 'function' || typeof map?.getSize !== 'function'
      || typeof map?.latLngToContainerPoint !== 'function') return;
    // A door's fly is still moving the camera: panning now would fight it. Its `moveend` brings us back.
    if (latest.flyInFlightRef?.current) return;
    pannedForRef.current = latest.locKey;
    const size = map.getSize();
    const panelWidth = placePanelWidth(size.x);
    const reduced = prefersReducedMotion();
    const offset = placePanelPan({
      point: map.latLngToContainerPoint([latest.location.lat, latest.location.lon]),
      size,
      panelWidth,
      obstacles: controlObstacles(container, size, panelWidth),
    });
    if (!offset) return;
    latest.onProgrammaticMove?.();
    map.panBy(offset, { animate: !reduced });
  }, [map]);
  useEffect(() => {
    if (!location) pannedForRef.current = null;
    else attemptPan();
  }, [locKey, location, attemptPan]);
  useEffect(() => {
    if (typeof map?.on !== 'function') return undefined;
    // After every handler of this `moveend` has run (a fly's own clears its in-flight flag), not during it.
    const later = () => queueMicrotask(attemptPan);
    map.on('moveend resize', later);
    const container = map.getContainer?.();
    const observer = typeof ResizeObserver === 'function' && container ? new ResizeObserver(later) : null;
    observer?.observe(container);
    return () => {
      map.off('moveend resize', later);
      observer?.disconnect();
    };
  }, [map, attemptPan]);

  const chromeRoot = map?.getContainer?.()?.parentElement ?? null;
  // A wildlife hide with no event at all is the ONE card that may exist without one (`dayMode`).
  const isDay = !event && dayMode && isHide;
  if (!location || (!event && !isDay) || !chromeRoot) return null;

  const bodyProps = {
    ...props, variant: 'panel', state, isDay, closeRef,
  };
  const sub = [location.regionName, ...subjectWordsOf(location.locationType)].filter(Boolean).join(' · ');

  return createPortal(
    <>
      {/* Keyed on the place so a new selection restarts the ring's two pulses. */}
      <span
        key={locKey}
        className="wf-selmk wf-selmk--panel"
        aria-hidden="true"
        data-testid="map-selection-ring"
        style={point ? { left: `${point.x}px`, top: `${point.y}px` } : { display: 'none' }}
      />
      <div
        className="wf-place-panel"
        role="group"
        aria-label={`${location.name}, selected`}
        data-testid="map-callout"
        data-variant="panel"
      >
        <div className="wf-place-head" data-testid="map-callout-head">
          <div className="wf-place-title">
            <b>{location.name}</b>
            {sub && <span className="wf-place-sub">{sub}</span>}
          </div>
          <div className="wf-place-controls">
            <FavouriteToggle
              kind="place"
              id={location.id ?? null}
              name={location.name}
              upsell={favouriteUpsell}
              testId="map-callout-favourite"
              icon
            />
            <button
              ref={closeRef}
              type="button"
              className="wf-place-close"
              data-testid="map-callout-close"
              aria-label="Close"
              onClick={() => onClose?.()}
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
        </div>
        {/* Between the head and the scroller, never inside the scroller: its trigger is in the fixed head, so an upsell
            that scrolled away with the body would open out of sight with focus on an invisible heading. */}
        <FavouriteUpsell upsell={favouriteUpsell} />
        <div className="wf-place-scroll" ref={scrollRef} data-testid="map-callout-scroll">
          <MapPlaceBody {...bodyProps} />
        </div>
        <div className="wf-place-actions" data-testid="map-callout-actions">
          <button
            type="button"
            data-testid="map-callout-zoom"
            onClick={() => map?.flyTo?.([location.lat, location.lon], Math.max(map.getZoom?.() ?? 0, ZOOM_TO_FLOOR))}
          >
            Zoom to it
          </button>
          {/* Withheld on a PAST window (outcome-rating-plan.md section 4 #14): the location sheet this opens is built
              from the briefing's windows, which never hold a past one. "Zoom to it" stays. */}
          {!event?.past && (
            <button
              type="button"
              data-testid="map-callout-open-in-plan"
              aria-haspopup="dialog"
              onClick={() => onOpenInPlan?.()}
            >
              Show in This week
            </button>
          )}
        </div>
      </div>
    </>,
    chromeRoot,
  );
}

MapPlacePanel.propTypes = {
  ...placeCardPropTypes,
  onProgrammaticMove: PropTypes.func,
  flyInFlightRef: PropTypes.shape({ current: PropTypes.bool }),
};
