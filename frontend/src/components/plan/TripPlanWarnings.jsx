import PropTypes from 'prop-types';
import WarningStrip from '../WarningStrip.jsx';
import { useWarnings } from '../../context/WarningsContext.jsx';
import { warningsForWindow } from '../../utils/warnings.js';
import { warningInputsFor } from '../../utils/locationSheet.js';

/** Places under the same warnings share one strip, named once. */
function grouped(served, { plan, places, slotIndex, scoreIndex }) {
  const event = { date: plan.date, eventType: plan.type };
  const groups = new Map();
  for (const place of places) {
    if (!place.location) continue;
    const warnings = warningsForWindow(served, {
      ...warningInputsFor(place.location, event, slotIndex, scoreIndex), locationId: place.id,
    });
    if (warnings.length === 0) continue;
    const key = warnings.map((w) => w.warningId).join(',');
    const group = groups.get(key) ?? { key, warnings, names: [] };
    group.names.push(place.location.name);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * The Met Office warnings over the plan's places, through the shared {@code WarningStrip}, naming the places.
 *
 * @param {object} props
 * @param {{date: string, type: string}} props.plan
 * @param {object[]} props.places
 * @param {?object} props.slotIndex
 * @param {?object} props.scoreIndex
 */
export default function TripPlanWarnings({ plan, places, slotIndex, scoreIndex }) {
  const served = useWarnings();
  return grouped(served, {
    plan, places, slotIndex, scoreIndex,
  }).map((group) => (
    <div key={group.key} className="wf-plan-warnings" data-testid="trip-plan-warnings">
      <p className="wf-plan-warnings-at">{`At ${group.names.join(', ')}:`}</p>
      <WarningStrip warnings={group.warnings} testId="trip-plan-warning-chips" />
    </div>
  ));
}

TripPlanWarnings.propTypes = {
  plan: PropTypes.shape({ date: PropTypes.string, type: PropTypes.string }).isRequired,
  places: PropTypes.arrayOf(PropTypes.object).isRequired,
  slotIndex: PropTypes.object,
  scoreIndex: PropTypes.object,
};
