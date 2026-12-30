import { useId } from 'react';
import PropTypes from 'prop-types';
import { formatDriveDuration } from '../../../utils/briefingDisplay.js';
import { useMapsApp } from '../../../hooks/useMapsApp.js';
import { directionsLink } from '../../../utils/mapPlaceGo.js';

/** One other place to park: what it is called, when to use it, the walk, and the way there. */
function Spot({ spot }) {
  const { href, target, rel, opens } = directionsLink(spot.lat, spot.lon);
  return (
    <li className="wf-place-park-row" data-testid="map-callout-parking-row">
      <div className="wf-place-park-words">
        <p className="wf-place-park-name">{spot.name}</p>
        {spot.whenToUse && <p className="wf-place-park-note">{spot.whenToUse}</p>}
        {spot.walkMinutes > 0 && <p className="wf-place-park-note">{`${formatDriveDuration(spot.walkMinutes)} walk`}</p>}
      </div>
      <a
        className="wf-btn wf-btn--quiet wf-place-park-link"
        href={href}
        target={target}
        rel={rel}
        aria-label={`Directions to ${spot.name}. ${opens}`}
      >
        Directions
      </a>
    </li>
  );
}

const spotShape = PropTypes.shape({
  name: PropTypes.string.isRequired,
  lat: PropTypes.number.isRequired,
  lon: PropTypes.number.isRequired,
  whenToUse: PropTypes.string,
  walkMinutes: PropTypes.number,
});

Spot.propTypes = { spot: spotShape.isRequired };

/**
 * "Other places to park" on the place card (parking-spots-plan.md "The place card"), for every signed-in role. It
 * draws nothing for a place with no other spots, or on a past window (no trip left to make).
 * No drive time is measured to them, so none is shown. The amber go button stays the card's one primary action (`screen-spec.md` C4).
 *
 * @param {object} props
 * @param {Array<{name: string, lat: number, lon: number, whenToUse: ?string, walkMinutes: ?number}>} [props.spots]
 *        the served spots, in the admin's order
 * @param {?{past: ?boolean}} [props.event] the active window
 */
export default function PlaceParking({ spots = [], event = null }) {
  const headingId = useId();
  useMapsApp(); // redraws the links when the maps app changes
  if (event?.past || spots.length === 0) return null;
  return (
    <section className="wf-place-park" aria-labelledby={headingId} data-testid="map-callout-parking">
      <h3 id={headingId} className="wf-place-park-head">Other places to park</h3>
      <ul className="wf-place-park-list">
        {spots.map((spot) => <Spot key={spot.name} spot={spot} />)}
      </ul>
    </section>
  );
}

PlaceParking.propTypes = {
  spots: PropTypes.arrayOf(spotShape),
  event: PropTypes.shape({ past: PropTypes.bool }),
};
