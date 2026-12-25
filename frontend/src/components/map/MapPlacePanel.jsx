import { useRef } from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import { markEscapeAnswered } from '../../utils/mapEscape.js';
import { useFavouriteUpsell } from '../shared/FavouriteToggle.jsx';
import { usePlaceBodyState } from '../../hooks/usePlaceBodyState.js';
import { useMapPoint } from '../../hooks/useMapPoint.js';
import { usePlacePanelPan } from '../../hooks/usePlacePanelPan.js';
import { usePlacePanelHost } from '../../hooks/usePlacePanelHost.js';
import { hasPlaceCard, isDayCard } from '../../utils/placeCardRules.js';
import PlacePanelBar from './PlacePanelBar.jsx';
import PlacePanelContent from './PlacePanelContent.jsx';
import { placeCardPropTypes } from './place/placeCardPropTypes.js';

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
 * @param {?{current: ?string}} [props.viewTakenRef] the place selected as the Ask camera took the view: not panned to
 */
export default function MapPlacePanel(props) {
  const {
    location, event = null, dayMode = false, stackNode = null, pickNav = null, onBackToAsk = null,
  } = props;
  const stacked = stackNode != null;
  const map = useMap();
  const favouriteUpsell = useFavouriteUpsell();
  const state = usePlaceBodyState(props);
  const { locKey, isHide } = state;
  const closeRef = useRef(null);
  const point = useMapPoint(map, location?.lat, location?.lon);
  usePlacePanelPan(map, {
    location, locKey, stacked, onProgrammaticMove: props.onProgrammaticMove, flyInFlightRef: props.flyInFlightRef,
    viewTakenRef: props.viewTakenRef,
  });
  const {
    host, chromeRoot, scrollRef, backRef,
  } = usePlacePanelHost({
    map, stackNode, locKey,
  });
  const isDay = isDayCard(event, dayMode, isHide);
  if (!hasPlaceCard(location, event, isDay) || !chromeRoot) return null;

  const bodyProps = {
    ...props, variant: 'panel', state, isDay, closeRef,
  };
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
          <PlacePanelBar
            stacked={stacked}
            pickNav={pickNav}
            onBackToAsk={onBackToAsk}
            backRef={backRef}
            closeRef={closeRef}
          />
        )}
        <PlacePanelContent
          bodyProps={bodyProps}
          upsell={favouriteUpsell}
          scrollRef={scrollRef}
          stacked={stacked}
          map={map}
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
  viewTakenRef: PropTypes.shape({ current: PropTypes.string }),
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
