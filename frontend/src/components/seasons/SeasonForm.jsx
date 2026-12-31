import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import SeasonIcon, { SEASON_ICON_KEYS, SEASON_ICON_NAMES, seasonIconKey } from '../shared/SeasonIcon.jsx';
import { inputClass, labelClass, selectClass } from '../users/userFormClasses.js';
import {
  MAX_SEASON_LABEL, MONTHS, daysIn, formError, formValues, monthDay, partsOf,
} from '../../utils/seasonAdmin.js';

/** A day and a month, as one `MM-dd`. */
function MonthDayField({ legend, value, onChange, testId }) {
  const { month, day } = partsOf(value);
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className={`${labelClass} p-0`}>{legend}</legend>
      <div className="flex gap-1.5">
        <select
          aria-label={`${legend}: day`}
          className={`${selectClass} !w-auto`}
          value={day}
          onChange={(e) => onChange(monthDay(month, Number(e.target.value)))}
          data-testid={`${testId}-day`}
        >
          {Array.from({ length: daysIn(month) }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select
          aria-label={`${legend}: month`}
          className={selectClass}
          value={month}
          onChange={(e) => onChange(monthDay(Number(e.target.value), day))}
          data-testid={`${testId}-month`}
        >
          {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
        </select>
      </div>
    </fieldset>
  );
}

MonthDayField.propTypes = {
  legend: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  testId: PropTypes.string.isRequired,
};

/** The shipped icons, one pressed. */
function IconPicker({ value, onChange }) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className={`${labelClass} p-0`}>Icon</legend>
      <div className="flex flex-wrap gap-1.5">
        {SEASON_ICON_KEYS.map((key) => {
          const on = seasonIconKey(value) === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(key)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-ctl phone:min-h-11 ${
                on ? 'border-ink bg-ink font-medium text-bg' : 'border-edge bg-chip text-ink-2 hover:text-ink'}`}
              data-testid={`season-icon-${key}`}
            >
              <SeasonIcon icon={key} className="size-4" />
              {SEASON_ICON_NAMES[key]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

IconPicker.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired };

/** A report of this year: a date, or nothing. */
function ReportField({ label, id, value, onChange }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <input
        id={id}
        type="date"
        className={inputClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={id}
      />
    </div>
  );
}

ReportField.propTypes = {
  label: PropTypes.string.isRequired,
  id: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
};

/**
 * Add or edit one season.
 *
 * @param {object} props
 * @param {?object} props.season the row being edited; null adds
 * @param {(values: object) => void} props.onSave called with checked values
 * @param {() => void} props.onCancel
 * @param {boolean} props.busy a write is out
 * @param {string} props.error the server's refusal of the last save
 */
export default function SeasonForm({ season = null, onSave, onCancel, busy, error = '' }) {
  const [values, setValues] = useState(() => formValues(season));
  const [refused, setRefused] = useState('');
  // The button that opened the form has gone, so the name field takes focus.
  const nameRef = useRef(null);
  useEffect(() => { nameRef.current?.focus(); }, []);
  const set = (field, value) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setRefused('');
  };
  const submit = (event) => {
    event.preventDefault();
    if (busy) return;
    const why = formError(values);
    if (why) {
      setRefused(why);
      return;
    }
    onSave(values);
  };
  const said = refused || error;
  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-3 rounded-md border border-line p-3"
      data-testid="season-form"
      aria-label={season ? `Edit ${season.label}` : 'Add season'}
    >
      <div>
        <label htmlFor="season-label" className={labelClass}>Name</label>
        <input
          id="season-label"
          type="text"
          autoComplete="off"
          ref={nameRef}
          maxLength={MAX_SEASON_LABEL}
          className={inputClass}
          value={values.label}
          onChange={(e) => set('label', e.target.value)}
          data-testid="season-label"
        />
      </div>
      <IconPicker value={values.icon} onChange={(icon) => set('icon', icon)} />
      <div className="grid grid-cols-2 gap-3 phone:grid-cols-1">
        <MonthDayField legend="Usual first day" value={values.startDay} onChange={(v) => set('startDay', v)} testId="season-start" />
        <MonthDayField legend="Usual last day" value={values.endDay} onChange={(v) => set('endDay', v)} testId="season-end" />
        <ReportField label="Reported out on (this year)" id="season-out-on" value={values.outOn} onChange={(v) => set('outOn', v)} />
        <ReportField label="Reported over on (this year)" id="season-over-on" value={values.overOn} onChange={(v) => set('overOn', v)} />
      </div>
      <label className="flex items-center gap-2 text-ctl text-ink phone:min-h-11">
        <input
          type="checkbox"
          className="shrink-0 phone:size-5"
          checked={values.enabled}
          onChange={(e) => set('enabled', e.target.checked)}
          data-testid="season-enabled"
        />
        Switched on
      </label>
      {said && <p className="text-xs text-danger" role="alert" data-testid="season-form-error">{said}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary text-sm phone:min-h-11" onClick={onCancel} data-testid="season-cancel">
          Cancel
        </button>
        <button
          type="submit"
          className="btn-primary text-sm phone:min-h-11 aria-disabled:opacity-50"
          aria-disabled={busy || undefined}
          data-testid="season-save"
        >
          {busy ? 'Saving…' : 'Save season'}
        </button>
      </div>
    </form>
  );
}

SeasonForm.propTypes = {
  season: PropTypes.object,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  busy: PropTypes.bool.isRequired,
  error: PropTypes.string,
};
