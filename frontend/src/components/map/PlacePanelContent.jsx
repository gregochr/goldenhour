import PropTypes from 'prop-types';
import { FavouriteUpsell } from '../shared/FavouriteToggle.jsx';
import MapPlaceHead from './MapPlaceHead.jsx';
import MapPlaceBody from './MapPlaceBody.jsx';
import MapPlaceActions from './MapPlaceActions.jsx';
import { placeActionProps } from '../../utils/placeActionProps.js';

/**
 * What the docked place panel shows under its bar: the fixed head, the Lite bookmark upsell, the scrolling write-up
 * and the fixed actions (map-place-panel-plan.md K2 to K4).
 *
 * @param {object} props
 * @param {object} props.bodyProps the card's own props plus its derived state (`MapPlaceBody`'s); `onClose`,
 *        `driveMinutes`, `distanceMiles`, `driveTo`, `viewlineUpsell` and `scoreIndex` are read from it too
 * @param {object} props.upsell the bookmark's upsell state ({@code useFavouriteUpsell})
 * @param {{current: ?HTMLElement}} props.scrollRef the scroller
 * @param {boolean} props.stacked over Ask: the head has no close button
 * @param {?object} props.map the Leaflet map "Zoom to it" flies
 */
export default function PlacePanelContent({
  bodyProps, upsell, scrollRef, stacked, map,
}) {
  const {
    location, event, driveMinutes, driveTo, viewlineUpsell, onClose, closeRef, state,
  } = bodyProps;
  return (
    <>
      <MapPlaceHead
        location={location}
        variant="panel"
        upsell={upsell}
        closeRef={closeRef}
        onClose={stacked ? null : () => onClose?.()}
        driveMinutes={driveMinutes}
        driveTo={driveTo}
        past={Boolean(event?.past)}
      />
      {/* Between the head and the scroller, never inside the scroller: its trigger is in the fixed head, so an upsell
          that scrolled away with the body would open out of sight with focus on an invisible heading. */}
      <FavouriteUpsell upsell={upsell} />
      <div className="wf-place-scroll" ref={scrollRef} data-testid="map-callout-scroll">
        <MapPlaceBody {...bodyProps} />
      </div>
      <MapPlaceActions
        className="wf-place-actions"
        testId="map-callout-actions"
        viewlineUpsell={viewlineUpsell}
        signpost={state.noteSignpost}
        noteTitle={state.noteTitle}
        {...placeActionProps(map, bodyProps)}
      />
    </>
  );
}

PlacePanelContent.propTypes = {
  bodyProps: PropTypes.object.isRequired,
  upsell: PropTypes.object.isRequired,
  scrollRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  stacked: PropTypes.bool.isRequired,
  map: PropTypes.object,
};
