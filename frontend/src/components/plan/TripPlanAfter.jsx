import PropTypes from 'prop-types';
import { howWasWords } from '../../utils/tripPlanWords.js';

/**
 * The page once the event has passed (plan-a-shoot-plan.md §4): which one the reader went to (with one place, how it was),
 * a button per place that opens the map at that window and place, where the rating block is. No pill, headline or ranking: naming the highest
 * rated would steer the reader to rate somewhere they did not go.
 *
 * @param {object} props
 * @param {object} props.entry the plan and its places
 * @param {function(object): void} props.onPick the place to open
 */
export default function TripPlanAfter({ entry, onPick }) {
  const { question, which } = howWasWords(entry.plan.type);
  return (
    <div className="wf-plan-after">
      <h3 className="wf-plan-headline" data-testid="trip-plan-which">{entry.plan.locationIds.length === 1 ? question : which}</h3>
      <ul className="wf-plan-which">
        {entry.places.filter((place) => place.location).map((place) => (
          <li key={place.id}>
            <button
              type="button"
              className="wf-btn wf-btn--secondary"
              data-testid="trip-plan-went"
              onClick={() => onPick(place)}
            >
              {place.location.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

TripPlanAfter.propTypes = {
  entry: PropTypes.shape({
    plan: PropTypes.shape({ type: PropTypes.string, locationIds: PropTypes.array }).isRequired,
    places: PropTypes.arrayOf(PropTypes.shape({
      id: PropTypes.number, location: PropTypes.shape({ name: PropTypes.string }),
    })).isRequired,
  }).isRequired,
  onPick: PropTypes.func.isRequired,
};
