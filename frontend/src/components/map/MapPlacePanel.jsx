import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import { placePanelPan, placePanelWidth } from '../../utils/mapCallout.js';
import { CAMERA_FIT_EVENT } from './camera/cameraGeometry.js';
import { prefersReducedMotion } from '../../utils/askCamera.js';
import { markEscapeAnswered } from '../../utils/mapEscape.js';
import { useAskPlaceSlot } from '../../context/AskPlaceSlotContext.jsx';
import { subjectWordsOf } from '../../utils/locationTypes.js';
import FavouriteToggle, { FavouriteUpsell, useFavouriteUpsell } from '../shared/FavouriteToggle.jsx';
import { usePlaceBodyState } from '../../hooks/usePlaceBodyState.js';
import { useMapPoint } from '../../hooks/useMapPoint.js';
import MapPlaceBody, { placeCardPropTypes } from './MapPlaceBody.jsx';
import MapPlaceActions from './MapPlaceActions.jsx';
import CloseButton from '../shared/CloseButton.jsx';

/** "Zoom to it" floors the zoom rather than merely flying to the point (README section 7 actions). */
const ZOOM_TO_FLOOR = 12.6;

/**
 * The right-hand controls a selected place must not be left under, by the selector that finds each (queried from the
 * map's chrome root) and the {@code right} offset the stylesheet gives it BEFORE the panel opens. Leaflet's own corner
 * is queried from its container and has none. While the panel is open each sits {@code panelWidth} further left.
 */
const OBSTACLES = [['[data-testid="photocast-scored-legend"]', 54]];
/** The top-left chrome (the window control and what hangs under it): left-anchored, so it never shifts with the panel. */
const LEFT_OBSTACLES = [
  '[data-testid="wf-map-chrome-tl"] *', '[data-testid="wf-win-control"]', '[data-testid="wf-map-chrome-bl"] *',
];
const LEAFLET_CORNER_SELECTOR = '.leaflet-bottom.leaflet-right';

/** How long after a stacked panel returns to the map's edge the dock's resize is given to settle before the pan, ms. */
const DOCK_SETTLE_MS = 300;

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
  const leftRects = LEFT_OBSTACLES.flatMap((selector) => [...(parent ? parent.querySelectorAll(selector) : [])])
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 1 && r.height > 1)
    .map((r) => ({
      left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top,
    }));
  const rightRects = found
    .map(([el, base]) => [el.getBoundingClientRect(), base])
    .filter(([r]) => r.width > 1 && r.height > 1)
    .map(([r, base]) => {
      const right = size.x - base - panelWidth;
      return {
        left: right - r.width, right, top: r.top - origin.top, bottom: r.bottom - origin.top,
      };
    });
  return [...rightRects, ...leftRects];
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
 * <p><b>Sharing Ask's column (K5).</b> Given {@code stackNode} (the Ask dock's place slot) the panel is hosted THERE, over
 * Ask, instead of at the map's edge: the head's close button becomes "‹ Back to Ask", Escape does the same, the map is not
 * covered (so the pan's clear area has no panel in it and the controls do not shift), and the Ask body under it is made
 * inert while it is up. The panel's DOM lives in one host element that is MOVED between the map's chrome root and the
 * slot, never re-created, so the write-up's scroll, focus and state survive Ask opening or closing under it; the pan and
 * the ring are not in the host and stay where they are. Given {@code pickNav} the bar also reads "Pick n of N".
 *
 * @param {object} props the same props as {@code MapCallout}, plus the below
 * @param {?Function} [props.onProgrammaticMove] called just before this panel moves the camera
 * @param {?HTMLElement} [props.stackNode] Ask's place slot: stack over Ask there instead of docking at the map's edge
 * @param {?{n: number, total: number, canPrev: boolean, canNext: boolean, onStep: function(number): void}} [props.pickNav]
 *        the current answer's pick this place is, and the way to step to its neighbours
 * @param {?Function} [props.onBackToAsk] "Back to Ask" and Escape while stacked
 * @param {?{show: boolean, onDismiss: function(): void, mapPaneRef: object}} [props.viewlineUpsell] the Lite viewline
 *        offer, drawn above the actions (it left the map's bottom-left corner on this width, Fell F5g)
 * @param {?{current: boolean}} [props.flyInFlightRef] true while a door's fly-to is moving the camera: the pan waits
 * @param {?{current: ?string}} [props.askTookViewRef] the place selected as the Ask camera took the view: not panned to
 */
export default function MapPlacePanel(props) {
  const {
    location, event = null, dayMode = false, userRole = null, ratings = null, slotIndex = null, scoreIndex = null,
    onOpenInPlan = null, onClose = null, onProgrammaticMove = null, flyInFlightRef = null,
    askTookViewRef = null,
    stackNode = null, pickNav = null, onBackToAsk = null, driveMinutes = null, distanceMiles = null, driveTo = null,
    viewlineUpsell = null,
  } = props;
  const stacked = stackNode != null;
  const placeSlot = useAskPlaceSlot();
  const cover = placeSlot?.cover ?? null;
  const map = useMap();
  const favouriteUpsell = useFavouriteUpsell();
  const state = usePlaceBodyState({
    location, event, userRole, ratings, slotIndex, scoreIndex,
  });
  const { locKey, isHide } = state;
  const closeRef = useRef(null);
  const scrollRef = useRef(null);
  // The panel's DOM, created once and moved between the map's chrome root and Ask's slot (see the class doc).
  const [host] = useState(() => {
    const el = document.createElement('div');
    el.className = 'wf-place-host';
    return el;
  });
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
      location, locKey, onProgrammaticMove, flyInFlightRef, askTookViewRef, stacked,
    };
  });
  const pannedForRef = useRef(null);
  // No pan until this time: the dock's resize is settling after a stacked panel came back to the map's edge.
  const settleUntilRef = useRef(0);
  const attemptPan = useCallback(() => {
    const latest = latestRef.current;
    if (!latest?.location) return;
    // Ask took the view while this place was selected: the selection is handled, and a later one pans as ever.
    if (latest.askTookViewRef?.current === latest.location.name) {
      latest.askTookViewRef.current = null;
      pannedForRef.current = latest.locKey;
    }
    if (pannedForRef.current === latest.locKey) return;
    const container = map?.getContainer?.();
    if (!container || !container.offsetWidth) return;
    if (Date.now() < settleUntilRef.current) return;
    if (typeof map?.panBy !== 'function' || typeof map?.getSize !== 'function'
      || typeof map?.latLngToContainerPoint !== 'function') return;
    // A door's fly is still moving the camera: panning now would fight it. Its `moveend` brings us back.
    if (latest.flyInFlightRef?.current) return;
    pannedForRef.current = latest.locKey;
    const size = map.getSize();
    // Stacked over Ask, the panel is not over the map at all: the clear area is the whole map, and the controls rest where
    // they always do.
    const panelWidth = latest.stacked ? 0 : placePanelWidth(size.x);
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
    // A door's fit that lands after the place was selected moves the camera under it: look again once it settles.
    const afterFit = () => {
      pannedForRef.current = null;
      later();
    };
    map.on(CAMERA_FIT_EVENT, afterFit);
    const container = map.getContainer?.();
    const observer = typeof ResizeObserver === 'function' && container ? new ResizeObserver(later) : null;
    observer?.observe(container);
    return () => {
      map.off('moveend resize', later);
      map.off(CAMERA_FIT_EVENT, afterFit);
      observer?.disconnect();
    };
  }, [map, attemptPan]);

  // Stacked → the map's edge (Ask closed, or the docked guide took its column): the place is panned clear of the panel
  // once, after the dock's resize has settled. The other way (the map keeps its whole width) never pans.
  const wasStackedRef = useRef(stacked);
  useEffect(() => {
    const was = wasStackedRef.current;
    wasStackedRef.current = stacked;
    if (!was || stacked) return undefined;
    pannedForRef.current = null;
    settleUntilRef.current = Date.now() + DOCK_SETTLE_MS;
    const timer = setTimeout(attemptPan, DOCK_SETTLE_MS + 20);
    return () => clearTimeout(timer);
  }, [stacked, attemptPan]);

  const chromeRoot = map?.getContainer?.()?.parentElement ?? null;
  const target = stackNode ?? chromeRoot;
  const backRef = useRef(null);
  // Hosting: move the one host into the slot or the chrome root. Focus, scroll and the cover are looked after in the
  // same layout effect, in this order: move the DOM, put back what the move cost (an element loses focus when it is
  // re-inserted), move focus INTO the panel if it was in the Ask body about to be made inert, then cover Ask.
  useLayoutEffect(() => {
    if (!target) return undefined;
    const focused = document.activeElement;
    const hadFocus = focused instanceof HTMLElement && host.contains(focused);
    const scrolled = scrollRef.current?.scrollTop ?? 0;
    const askHadFocus = stacked && focused instanceof HTMLElement && stackNode.parentElement?.contains(focused)
      && !stackNode.contains(focused);
    if (host.parentNode !== target) target.appendChild(host);
    if (scrollRef.current) scrollRef.current.scrollTop = scrolled;
    if (hadFocus) focused.focus({ preventScroll: true });
    else if (askHadFocus) (backRef.current ?? scrollRef.current)?.focus({ preventScroll: true });
    if (stacked) cover?.set(true);
    return () => {
      if (stacked) cover?.set(false);
    };
  }, [target, stacked, stackNode, host, cover]);
  useLayoutEffect(() => () => host.remove(), [host]);
  // A wildlife hide with no event at all is the ONE card that may exist without one (`dayMode`).
  const isDay = !event && dayMode && isHide;
  if (!location || (!event && !isDay) || !chromeRoot) return null;

  const bodyProps = {
    ...props, variant: 'panel', state, isDay, closeRef,
  };
  const sub = [location.regionName, ...subjectWordsOf(location.locationType)].filter(Boolean).join(' · ');

  const onPanelKeyDown = (press) => {
    // Stacked over Ask, Escape is "Back to Ask". The panel answers its own press: Ask's native Escape listener ignores
    // anything from inside the slot, and the pane's handler never hears it (it is stopped here, so one press is one layer).
    if (!stacked || press.key !== 'Escape' || press.defaultPrevented || press.nativeEvent?.isComposing) return;
    press.preventDefault();
    press.stopPropagation();
    markEscapeAnswered(press.nativeEvent);
    onBackToAsk?.();
  };

  return (
    <>
      {/* The ring stays on the map whichever column the panel is in, and is keyed on the place so a new selection
          restarts its two pulses. */}
      {createPortal(
        <span
          key={locKey}
          className="wf-selmk wf-selmk--panel"
          aria-hidden="true"
          data-testid="map-selection-ring"
          style={point ? { left: `${point.x}px`, top: `${point.y}px` } : { display: 'none' }}
        />,
        chromeRoot,
      )}
      {createPortal(
        // The keydown is on a labelled group, not an interactive control: it only hears Escape from inside.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
        <div
          className="wf-place-panel"
          role="group"
          aria-label={`${location.name}, selected`}
          data-testid="map-callout"
          data-variant="panel"
          data-placement={stacked ? 'stacked' : 'edge'}
          onKeyDown={onPanelKeyDown}
        >
        {(stacked || pickNav) && (
          <div className="wf-place-bar" data-testid="map-place-bar">
            {stacked && (
              <button
                ref={(node) => { backRef.current = node; closeRef.current = node; }}
                type="button"
                className="wf-place-back"
                data-testid="map-place-back"
                onClick={() => onBackToAsk?.()}
              >
                <span aria-hidden="true">‹</span>
                Back to Ask
              </button>
            )}
            {pickNav && (
              <div className="wf-place-pick" role="group" aria-label="Ask picks" data-testid="map-place-pick">
                {/* Announced as it steps: the arrows keep focus, so nothing else says the place has changed. */}
                <span className="wf-place-pick-n" data-testid="map-place-pick-n" aria-live="polite">
                  {`Pick ${pickNav.n} of ${pickNav.total}`}
                </span>
                <button
                  type="button"
                  className="wf-place-step"
                  data-testid="map-place-pick-prev"
                  aria-label="Previous pick"
                  aria-disabled={pickNav.canPrev ? undefined : 'true'}
                  onClick={() => { if (pickNav.canPrev) pickNav.onStep(-1); }}
                >
                  <span aria-hidden="true">‹</span>
                </button>
                <button
                  type="button"
                  className="wf-place-step"
                  data-testid="map-place-pick-next"
                  aria-label="Next pick"
                  aria-disabled={pickNav.canNext ? undefined : 'true'}
                  onClick={() => { if (pickNav.canNext) pickNav.onStep(1); }}
                >
                  <span aria-hidden="true">›</span>
                </button>
              </div>
            )}
          </div>
        )}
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
            {!stacked && (
              <CloseButton
                ref={closeRef}
                label={`Close ${location.name}`}
                testId="map-callout-close"
                onClick={() => onClose?.()}
              />
            )}
          </div>
        </div>
        {/* Between the head and the scroller, never inside the scroller: its trigger is in the fixed head, so an upsell
            that scrolled away with the body would open out of sight with focus on an invisible heading. */}
        <FavouriteUpsell upsell={favouriteUpsell} />
        <div className="wf-place-scroll" ref={scrollRef} data-testid="map-callout-scroll">
          <MapPlaceBody {...bodyProps} />
        </div>
        <MapPlaceActions
          className="wf-place-actions"
          testId="map-callout-actions"
          location={location}
          event={event}
          scoreIndex={scoreIndex}
          driveMinutes={driveMinutes}
          distanceMiles={distanceMiles}
          driveTo={driveTo}
          viewlineUpsell={viewlineUpsell}
          onZoom={() => map?.flyTo?.([location.lat, location.lon], Math.max(map.getZoom?.() ?? 0, ZOOM_TO_FLOOR))}
          onOpenInPlan={(opener) => onOpenInPlan?.(opener)}
        />
        </div>,
        host,
      )}
    </>
  );
}

MapPlacePanel.propTypes = {
  ...placeCardPropTypes,
  onProgrammaticMove: PropTypes.func,
  flyInFlightRef: PropTypes.shape({ current: PropTypes.bool }),
  askTookViewRef: PropTypes.shape({ current: PropTypes.string }),
  stackNode: PropTypes.instanceOf(Element),
  pickNav: PropTypes.shape({
    n: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
    canPrev: PropTypes.bool.isRequired,
    canNext: PropTypes.bool.isRequired,
    onStep: PropTypes.func.isRequired,
  }),
  onBackToAsk: PropTypes.func,
  viewlineUpsell: PropTypes.shape({
    show: PropTypes.bool,
    onDismiss: PropTypes.func,
    mapPaneRef: PropTypes.shape({ current: PropTypes.any }),
  }),
};
