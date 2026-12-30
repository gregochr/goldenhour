import PropTypes from 'prop-types';
import { MAX_HOURS } from '../../hooks/useSimulateWarning.js';
import { inputClass, labelClass, selectClass, sectionLabelClass } from '../users/userFormClasses.js';
import ClearSimulated from './ClearSimulated.jsx';
import { BUSY_CLASS } from './warningsAdminShared.js';

const LEVELS = ['Yellow', 'Amber', 'Red'];

/**
 * The form that inserts a clearly simulated warning. It holds nothing: what was typed lives in the panel, so that
 * it outlasts a failed reload.
 */
export default function SimulateWarningForm({
  form, setField, onSubmit, busy, formError, created, canClear, onClear, clearing, clearError, cleared,
}) {
  return (
    <section aria-labelledby="warnings-admin-simulate" className="flex flex-col gap-3">
      <h3
        id="warnings-admin-simulate"
        className={`${sectionLabelClass} focus-visible:outline-2 focus-visible:outline-focus`}
        tabIndex={-1}
        data-testid="warnings-simulate-heading"
      >
        Simulate a warning
      </h3>
      <p className="text-xs text-ink-3">
        Inserts a half-degree square around a point. It is shown here only: no reader, whatever their role, sees a
        simulated warning anywhere else.
      </p>
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-3 not-phone:grid-cols-2" data-testid="warnings-simulate-form" noValidate>
        <div>
          <label htmlFor="warnings-sim-level" className={labelClass}>Level</label>
          <select id="warnings-sim-level" className={selectClass} value={form.level} onChange={setField('level')}>
            {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="warnings-sim-types" className={labelClass}>Weather types (comma separated)</label>
          <input id="warnings-sim-types" className={inputClass} value={form.weatherTypes} onChange={setField('weatherTypes')} />
        </div>
        <div>
          <label htmlFor="warnings-sim-lat" className={labelClass}>Latitude</label>
          <input id="warnings-sim-lat" className={inputClass} inputMode="decimal" value={form.latitude} onChange={setField('latitude')} />
        </div>
        <div>
          <label htmlFor="warnings-sim-lon" className={labelClass}>Longitude</label>
          <input id="warnings-sim-lon" className={inputClass} inputMode="decimal" value={form.longitude} onChange={setField('longitude')} />
        </div>
        <div>
          <label htmlFor="warnings-sim-hours" className={labelClass}>Valid for (hours, 1 to {MAX_HOURS})</label>
          <input id="warnings-sim-hours" className={inputClass} inputMode="numeric" value={form.durationHours} onChange={setField('durationHours')} />
        </div>
        <div>
          <label htmlFor="warnings-sim-headline" className={labelClass}>Headline (optional)</label>
          <input id="warnings-sim-headline" className={inputClass} value={form.headline} onChange={setField('headline')} />
        </div>
        <div className="not-phone:col-span-2 flex flex-wrap items-center gap-3">
          {/* aria-disabled, not `disabled`, which drops the focus of the button just pressed (`utils/busyButton.js`). */}
          <button
            type="submit"
            className={BUSY_CLASS}
            aria-disabled={busy || clearing || undefined}
            data-testid="warnings-simulate-submit"
          >
            {busy ? 'Simulating…' : 'Simulate warning'}
          </button>
          <ClearSimulated
            canClear={canClear}
            onClear={onClear}
            busy={busy || clearing}
            clearing={clearing}
            clearError={clearError}
            cleared={cleared}
          />
          {formError && (
            <p role="alert" className="text-sm text-danger" data-testid="warnings-simulate-error">{formError}</p>
          )}
          {created && (
            <p role="status" className="text-sm text-ink-2" data-testid="warnings-simulate-done">
              Created <span className="tabular-nums">{created}</span>
            </p>
          )}
        </div>
      </form>
    </section>
  );
}

SimulateWarningForm.propTypes = {
  form: PropTypes.shape({
    level: PropTypes.string.isRequired,
    weatherTypes: PropTypes.string.isRequired,
    headline: PropTypes.string.isRequired,
    durationHours: PropTypes.string.isRequired,
    latitude: PropTypes.string.isRequired,
    longitude: PropTypes.string.isRequired,
  }).isRequired,
  setField: PropTypes.func.isRequired,
  onSubmit: PropTypes.func.isRequired,
  busy: PropTypes.bool.isRequired,
  formError: PropTypes.string,
  created: PropTypes.string,
  canClear: PropTypes.bool.isRequired,
  onClear: PropTypes.func.isRequired,
  clearing: PropTypes.bool.isRequired,
  clearError: PropTypes.string,
  cleared: PropTypes.bool.isRequired,
};
