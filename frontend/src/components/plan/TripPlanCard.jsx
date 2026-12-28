import PropTypes from 'prop-types';
import MovedGraph from '../map/place/MovedGraph.jsx';
import RatingMark from '../map/RatingMark.jsx';
import RatingPill from '../map/place/RatingPill.jsx';
import { graphName } from '../../utils/movedWords.js';
import { rampFor } from '../../utils/scoreRamp.js';
import { ratingFace } from '../../utils/ratingFace.js';
import { useTheme } from '../../hooks/useTheme.js';
import { STANDOUT_WORD } from '../../utils/verdictWords.js';

/** The pill, or the words for a place with no star. */
const STATE_WORDS = { NOT_RATED: 'Not rated', STOOD_DOWN: 'Stood down', UNAVAILABLE: 'No longer available' };

/**
 * One place on the plan page: its name and the map's verdict pill (with the Standout mark at 5), the forecast's moves in the compact graph, when to leave
 * (or when the sunrise is) and Remove.
 *
 * @param {object} props
 * @param {?object} props.fact the served update's place, or null while it is read
 * @param {object} props.place what the card knows of it ({@code tripPlanPlaces})
 * @param {string} props.name
 * @param {boolean} props.best it is the one to drive to
 * @param {'sunrise'|'sunset'} props.kind
 * @param {Date} props.now
 * @param {function(): void} props.onRemove
 */
export default function TripPlanCard({
  fact = null, place, name, best, kind, now, onRemove,
}) {
  const history = fact?.history ?? null;
  const ramp = rampFor(useTheme());
  const rated = fact?.state === 'RATED';
  return (
    <li className="wf-plan-card" data-testid="trip-plan-card" data-best={best ? 'true' : undefined}>
      <div className="wf-plan-card-head">
        <span className="wf-plan-card-name">{name}</span>
        {rated && (
          <span className="wf-plan-card-rating" data-rating={fact.stars}>
            <RatingPill rating={fact.stars} words />
            {ratingFace(fact.stars, true).standout && (
              <span className="wf-plan-card-standout" data-testid="trip-plan-standout">
                <RatingMark rating={fact.stars} words color={ramp.hex(fact.stars)} />
                {` ${STANDOUT_WORD}`}
              </span>
            )}
          </span>
        )}
        {fact && fact.state !== 'RATED' && <span className="wf-plan-card-state">{STATE_WORDS[fact.state]}</span>}
      </div>
      {history && history.points.length > 1 && (
        <MovedGraph points={history.points} name={graphName(history, { now })} kind={kind} compact />
      )}
      <div className="wf-plan-card-foot">
        <span className="wf-plan-card-at" data-testid="trip-plan-card-at">{place.atLabel}</span>
        <button
          type="button"
          className="wf-btn wf-btn--secondary"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
          data-testid="trip-plan-remove"
        >
          Remove
        </button>
      </div>
    </li>
  );
}

TripPlanCard.propTypes = {
  fact: PropTypes.shape({
    state: PropTypes.string.isRequired,
    stars: PropTypes.number,
    history: PropTypes.shape({ points: PropTypes.array.isRequired }),
  }),
  place: PropTypes.shape({ atLabel: PropTypes.string }).isRequired,
  name: PropTypes.string.isRequired,
  best: PropTypes.bool.isRequired,
  kind: PropTypes.oneOf(['sunrise', 'sunset']).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  onRemove: PropTypes.func.isRequired,
};
