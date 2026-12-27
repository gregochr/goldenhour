import PropTypes from 'prop-types';
import { useTripPlans } from '../../context/TripPlanContext.jsx';
import { isWildlifeOnly } from '../../utils/locationTypes.js';
import { planButtonWords } from '../../utils/tripPlanWords.js';

/** A wood's and a bluebell wood's star is not a sky forecast, so neither can be planned (plan-a-shoot-plan.md §3). */
const NOT_PLANNABLE = ['WOODLAND', 'BLUEBELL'];

/** The server's own test ({@code supportsTargetType}): no light types, or ALLDAY, is every event. */
function forecastFor(solarEventType, eventType) {
  const types = [solarEventType ?? []].flat();
  return types.length === 0 || types.includes('ALLDAY') || types.includes(eventType);
}

/** Whether this place and window may be planned: a live sunrise or sunset of an enabled sky place, on a day at home. */
export function plannable(location, event, travelDay) {
  if (event?.kind !== 'solar' || event.past || travelDay || location?.id == null) return false;
  if (location.enabled === false || isWildlifeOnly(location.locationType)) return false;
  if (!forecastFor(location.solarEventType, event.eventType)) return false;
  return ![location.locationType ?? []].flat().some((type) => NOT_PLANNABLE.includes(type));
}

/**
 * "＋ Plan", then "✓ Planned", beside the place card's directions button (plan-a-shoot-plan.md §4). The words carry the
 * state (no {@code aria-pressed}), as the bookmark's do; the press is optimistic and the toast says what happened, with
 * Undo. Draws nothing for a Lite reader, under a Rewind, before the reader's plans are read, or where the place or window
 * cannot be planned: then {@code children} (the directions button) are all there is, exactly as before. With a button to
 * draw, the two share a row.
 *
 * @param {object} props
 * @param {object} props.location the selected place
 * @param {?object} props.event the window on screen
 * @param {boolean} [props.travelDay] the window falls on a travel day
 * @param {React.ReactNode} props.children the directions button the row is shared with
 */
export default function PlanButton({
  location, event = null, travelDay = false, children,
}) {
  const plans = useTripPlans();
  if (plans.status !== 'ready' || !plannable(location, event, travelDay)) return children;
  const planned = plans.isPlanned(event.date, event.eventType, location.id);
  const words = planButtonWords(planned, location.name, event.date, event.eventType);
  return (
    <div className="wf-place-go-row">
      {children}
      <button
        type="button"
        className="wf-btn wf-btn--secondary wf-plan-btn"
        data-testid="map-callout-plan"
        data-planned={planned ? 'true' : 'false'}
        aria-label={words.name}
        onClick={() => { void plans.setPlanned(event.date, event.eventType, location.id, !planned); }}
      >
        <span className="wf-plan-mark" aria-hidden="true">{planned ? '✓' : '＋'}</span>
        <span>{words.visible}</span>
      </button>
    </div>
  );
}

PlanButton.propTypes = {
  location: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string,
    enabled: PropTypes.bool,
    solarEventType: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
    locationType: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
  }).isRequired,
  event: PropTypes.shape({
    kind: PropTypes.string, past: PropTypes.bool, date: PropTypes.string, eventType: PropTypes.string,
  }),
  travelDay: PropTypes.bool,
  children: PropTypes.node.isRequired,
};
