import PropTypes from 'prop-types';
import MovedGraph from '../map/place/MovedGraph.jsx';
import { RuledOutPill } from '../map/place/RatingPill.jsx';
import WordPill from '../map/place/WordPill.jsx';
import { graphName } from '../../utils/movedGraph.js';
import { cardHistory } from '../../utils/tripPlanPageWords.js';

/** The words for a place with no pill. */
const STATE_WORDS = { NOT_RATED: 'Not rated', UNAVAILABLE: 'No longer available' };

/**
 * One place on the plan page: its name and the map's verdict pill (with the Standout mark at 5), how the forecast has
 * moved ({@code cardHistory}), when to leave (or when the sunrise is) and Remove.
 *
 * @param {object} props
 * @param {?object} props.fact the served update's place, or null while it is read
 * @param {object} props.place what the card knows of it ({@code tripPlanPlaces})
 * @param {string} props.name
 * @param {boolean} props.best it is the one to drive to
 * @param {'sunrise'|'sunset'} props.kind
 * @param {Date} props.now
 * @param {boolean} props.baselinePassed the served update's
 * @param {function(): void} props.onRemove
 */
export default function TripPlanCard({
  fact = null, place, name, best, kind, now, baselinePassed, onRemove,
}) {
  const history = cardHistory(fact, { baselinePassed, now });
  const rated = fact?.state === 'RATED';
  return (
    <li className="wf-plan-card" data-testid="trip-plan-card" data-best={best ? 'true' : undefined}>
      <div className="wf-plan-card-head">
        <span className="wf-plan-card-name">{name}</span>
        {rated && (
          <span className="wf-plan-card-rating" data-rating={fact.stars}>
            <WordPill rating={fact.stars} standoutClass="wf-plan-card-standout" standoutTestId="trip-plan-standout" withMark />
          </span>
        )}
        {fact?.state === 'STOOD_DOWN' && <span className="wf-plan-card-rating"><RuledOutPill /></span>}
        {fact && STATE_WORDS[fact.state] && <span className="wf-plan-card-state">{STATE_WORDS[fact.state]}</span>}
      </div>
      {history?.line && (
        <p className="wf-plan-card-steady" data-testid="trip-plan-card-steady">
          {history.line.before}
          <span className="wf-plan-card-steady-word" data-tier={history.line.tier}>{history.line.word}</span>
          {history.line.after}
        </p>
      )}
      {history?.graph && (
        <div>
          {/* The graph's own name opens with these words, so a screen reader is not told them twice. */}
          <p className="wf-plan-card-caption" aria-hidden="true">Rating at each forecast</p>
          <MovedGraph points={fact.history.points} name={graphName(fact.history, { now })} kind={kind} />
        </div>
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
    fresh: PropTypes.bool,
    history: PropTypes.shape({ points: PropTypes.array.isRequired }),
  }),
  place: PropTypes.shape({ atLabel: PropTypes.string }).isRequired,
  name: PropTypes.string.isRequired,
  best: PropTypes.bool.isRequired,
  kind: PropTypes.oneOf(['sunrise', 'sunset']).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  baselinePassed: PropTypes.bool.isRequired,
  onRemove: PropTypes.func.isRequired,
};
