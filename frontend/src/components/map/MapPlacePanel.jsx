import { useEffect, useLayoutEffect, useRef } from 'react';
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
 * map's chrome root, or, for Leaflet's own corner, from its container). They are the controls that move left while
 * the panel is open, so the pan reads them at their FINAL positions.
 */
const OBSTACLE_SELECTORS = ['[data-testid="wf-map-chrome-tr"]', '[data-testid="photocast-scored-legend"]'];
const LEAFLET_CORNER_SELECTOR = '.leaflet-bottom.leaflet-right';

/**
 * The obstacle rects for {@link placePanelPan}: the right-hand controls, container-relative, at the positions they
 * will rest in once the panel's {@code right} transition has finished.
 *
 * <p>On the commit that opens the panel the controls have not started moving (a transition begins from the value
 * the first style read sees), so they are read where they stand and carried {@code shift} px left; on a swap they are
 * already home and {@code shift} is 0. Reduced motion has no transition, so it never shifts either.
 *
 * @param {HTMLElement} container the Leaflet container
 * @param {number} shift how far left the controls are still to travel, px
 * @returns {Array<{left: number, top: number, right: number, bottom: number}>}
 */
function controlObstacles(container, shift) {
  const parent = container.parentElement;
  const origin = container.getBoundingClientRect();
  const els = [
    ...(parent ? parent.querySelectorAll(OBSTACLE_SELECTORS.join(', ')) : []),
    ...container.querySelectorAll(LEAFLET_CORNER_SELECTOR),
  ];
  return els.map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 1 && r.height > 1)
    .map((r) => ({
      left: r.left - origin.left - shift,
      right: r.right - origin.left - shift,
      top: r.top - origin.top,
      bottom: r.bottom - origin.top,
    }));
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
 */
export default function MapPlacePanel(props) {
  const {
    location, event = null, dayMode = false, userRole = null, ratings = null, slotIndex = null, scoreIndex = null,
    onOpenInPlan = null, onClose = null, onProgrammaticMove = null,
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

  // "On open": keep the view, pan only if the place would be hidden. ONCE per new selection.
  const pannedForRef = useRef(null);
  const firstRunRef = useRef(true);
  useEffect(() => {
    const justOpened = firstRunRef.current;
    firstRunRef.current = false;
    if (!location) {
      pannedForRef.current = null;
      return;
    }
    if (pannedForRef.current === locKey) return;
    const container = map?.getContainer?.();
    // A hidden shell pane still reports a cached Leaflet size: hold, and pan when the place is next selected visibly.
    if (!container || !container.offsetWidth) return;
    if (typeof map?.panBy !== 'function' || typeof map?.getSize !== 'function'
      || typeof map?.latLngToContainerPoint !== 'function') return;
    pannedForRef.current = locKey;
    const size = map.getSize();
    const panelWidth = placePanelWidth(size.x);
    const reduced = prefersReducedMotion();
    const delta = placePanelPan({
      point: map.latLngToContainerPoint([location.lat, location.lon]),
      size,
      panelWidth,
      obstacles: controlObstacles(container, justOpened && !reduced ? panelWidth : 0),
    });
    if (!delta) return;
    onProgrammaticMove?.();
    map.panBy(delta, { animate: !reduced });
    // The pan is keyed on the place alone: the caller's callback and the map's identity are not reasons to re-pan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locKey, map]);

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
        <div className="wf-place-scroll" ref={scrollRef} data-testid="map-callout-scroll">
          <FavouriteUpsell upsell={favouriteUpsell} />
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
};
