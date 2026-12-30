import React from 'react';
import PropTypes from 'prop-types';
import SavingStatus from './scheduler/SavingStatus.jsx';
import { MAX_OFFSET_MINUTES, MIN_OFFSET_MINUTES } from '../utils/schedulerSolar.js';

/** How a button held by a save in flight looks. */
const HELD = 'aria-disabled:opacity-50 aria-disabled:cursor-default';

export const INPUT_CLASSES =
  'bg-bg border border-edge rounded px-2 py-1 text-xs text-ink';

/**
 * Solar rule fields: the event and the offset in minutes, each labelled.
 *
 * @param {object} props
 * @param {string} props.idPrefix - unique prefix for the input ids
 * @param {string} props.event - SUNRISE or SUNSET
 * @param {string} props.offset - the offset as typed
 * @param {Function} props.onEvent - receives the new event
 * @param {Function} props.onOffset - receives the new offset text
 * @param {string|null} props.offsetError - the validation message, if any
 */
export function RuleFields({ idPrefix, event, offset, onEvent, onOffset, offsetError }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1 text-xs text-ink-2" htmlFor={`${idPrefix}-offset`}>
        Minutes before the event
        <input
          id={`${idPrefix}-offset`}
          type="text"
          inputMode="numeric"
          value={offset}
          onChange={(e) => onOffset(e.target.value)}
          aria-invalid={offsetError ? 'true' : 'false'}
          aria-describedby={offsetError ? `${idPrefix}-offset-error` : undefined}
          className={`${INPUT_CLASSES} w-24 tabular-nums`}
          data-testid={`${idPrefix}-offset`}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-ink-2" htmlFor={`${idPrefix}-event`}>
        Solar event
        <select
          id={`${idPrefix}-event`}
          value={event}
          onChange={(e) => onEvent(e.target.value)}
          className={INPUT_CLASSES}
          data-testid={`${idPrefix}-event`}
        >
          <option value="SUNRISE">Sunrise</option>
          <option value="SUNSET">Sunset</option>
        </select>
      </label>
      <span className="text-xs text-ink-2 basis-full">
        Whole minutes, {MIN_OFFSET_MINUTES} to {MAX_OFFSET_MINUTES}.
      </span>
      {offsetError && (
        <span
          id={`${idPrefix}-offset-error`}
          className="text-xs text-danger basis-full"
          role="alert"
          data-testid={`${idPrefix}-offset-error`}
        >
          {offsetError}
        </span>
      )}
    </div>
  );
}

RuleFields.propTypes = {
  idPrefix: PropTypes.string.isRequired,
  event: PropTypes.string.isRequired,
  offset: PropTypes.string.isRequired,
  onEvent: PropTypes.func.isRequired,
  onOffset: PropTypes.func.isRequired,
  offsetError: PropTypes.string,
};

/** What the switch dialog says about the way back. */
function switchNote(toCron, oneWay) {
  if (!toCron) return 'Switching back to a fixed time later drops this rule; the stored cron then runs the job.';
  return oneWay
    ? 'Switching back to a fixed time drops the sun-relative rule. This screen does not offer to make this job sun-relative again.'
    : 'Switching back to a fixed time drops the sun-relative rule. Switching to sun-relative again starts from the plan\'s proposed rule, which you can edit before confirming.';
}

/**
 * The before/after next-fire summary and the explanatory note of the switch dialog.
 *
 * @param {object} props
 * @param {string} props.before - the "Next fire before" text
 * @param {string} props.after - the "Next fire after" text
 * @param {boolean} props.toCron - true when switching back to a fixed time
 * @param {boolean} [props.oneWay] - true for a job this screen does not offer to make sun-relative again
 */
export function SwitchSummary({ before, after, toCron, oneWay = false }) {
  return (
    <>
      <dl className="text-xs text-ink-2 flex flex-col gap-1" data-testid="switch-summary">
        <div>
          <dt className="inline text-ink-2">Next fire before: </dt>
          <dd className="inline" data-testid="switch-before">
            {before}
          </dd>
        </div>
        <div>
          <dt className="inline text-ink-2">Next fire after: </dt>
          <dd className="inline" data-testid="switch-after">
            {after}
          </dd>
        </div>
      </dl>
      <p className="text-xs text-ink-2">
        {switchNote(toCron, oneWay)}
      </p>
    </>
  );
}

SwitchSummary.propTypes = {
  before: PropTypes.string.isRequired,
  after: PropTypes.string.isRequired,
  toCron: PropTypes.bool.isRequired,
  oneWay: PropTypes.bool,
};

/**
 * A red alert line (the edit form's cron and request errors).
 *
 * @param {object} props
 * @param {string} props.testId - the data-testid
 * @param {string} props.text - the message
 */
export function AlertLine({ testId, text }) {
  return (
    <p className="text-xs text-danger" role="alert" data-testid={testId}>
      {text}
    </p>
  );
}

AlertLine.propTypes = {
  testId: PropTypes.string.isRequired,
  text: PropTypes.string.isRequired,
};

/**
 * The fallback cron input of the edit form.
 *
 * @param {object} props
 * @param {string} props.jobKey - the job's key
 * @param {string} props.cron - the cron as typed
 * @param {boolean} props.disabled - true while saving
 * @param {Function} props.onChange - receives the new cron text
 */
export function CronField({ jobKey, cron, disabled, onChange }) {
  return (
    <label
      className="flex flex-col gap-1 text-xs text-ink-2"
      htmlFor={`solar-edit-${jobKey}-cron`}
    >
      Fallback cron (UTC), used on any day the solar time cannot be computed
      <input
        id={`solar-edit-${jobKey}-cron`}
        type="text"
        value={cron}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={`${INPUT_CLASSES} tabular-nums w-full max-w-xs phone:min-h-11`}
        data-testid={`solar-edit-${jobKey}-cron`}
      />
    </label>
  );
}

CronField.propTypes = {
  jobKey: PropTypes.string.isRequired,
  cron: PropTypes.string.isRequired,
  disabled: PropTypes.bool.isRequired,
  onChange: PropTypes.func.isRequired,
};

/**
 * The Save and Cancel buttons of the edit form.
 *
 * @param {object} props
 * @param {string} props.jobKey - the job's key
 * @param {boolean} props.saveDisabled - true when there is nothing that can be saved
 * @param {boolean} props.saving - true while a save is out: both buttons are held, focusable
 * @param {Function} props.onSave - Save handler
 * @param {Function} props.onCancel - Cancel handler
 */
export function EditActions({ jobKey, saveDisabled, saving = false, onSave, onCancel }) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={onSave}
        disabled={saveDisabled && !saving}
        aria-disabled={saving || undefined}
        className={`text-xs text-ok hover:underline disabled:opacity-50 phone:min-h-11 ${HELD}`}
        data-testid={`save-btn-${jobKey}`}
      >
        Save
      </button>
      <button
        type="button"
        onClick={() => { if (!saving) onCancel(); }}
        aria-disabled={saving || undefined}
        className={`text-xs text-ink-2 hover:text-ink phone:min-h-11 ${HELD}`}
        data-testid={`cancel-btn-${jobKey}`}
      >
        Cancel
      </button>
      <SavingStatus jobKey={jobKey} saving={saving} />
    </div>
  );
}

EditActions.propTypes = {
  jobKey: PropTypes.string.isRequired,
  saveDisabled: PropTypes.bool.isRequired,
  saving: PropTypes.bool,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
