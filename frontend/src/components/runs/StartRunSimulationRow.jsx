import PropTypes from 'prop-types';
import { sectionLabelClass } from '../users/userFormClasses.js';

/**
 * The Start a run panel's Testing section: the aurora simulation's state and the button that opens its dialog.
 *
 * @param {object} props
 * @param {boolean} [props.simulated] whether the aurora status says it is simulated
 * @param {() => void} props.onSimulate opens the simulation dialog
 */
export default function StartRunSimulationRow({ simulated = false, onSimulate }) {
  return (
    <section className="px-[18px] py-[14px] max-[639px]:px-4" data-testid="start-group-testing">
      <h3 className={`${sectionLabelClass} mb-2.5`}>Testing</h3>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-ctl font-medium text-ink">Aurora simulation</p>
          <p className="mt-0.5 text-row text-ink-2">
            Injects fake NOAA data so the aurora UI can be tested.
          </p>
          <p
            className={`mt-0.5 text-row ${simulated ? 'text-caution' : 'text-ink-3'}`}
            data-testid="aurora-simulation-state"
          >
            {simulated ? 'On.' : 'Off.'}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary shrink-0 text-sm max-[639px]:min-h-11"
          onClick={onSimulate}
          title={simulated ? 'Simulation active — click to manage' : 'Inject fake NOAA data for UI testing'}
          data-testid="aurora-simulate-btn"
        >
          Simulate…
        </button>
      </div>
    </section>
  );
}

StartRunSimulationRow.propTypes = {
  simulated: PropTypes.bool,
  onSimulate: PropTypes.func.isRequired,
};
