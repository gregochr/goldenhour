import React from 'react';
import PropTypes from 'prop-types';
import { MAX_OFFSET_MINUTES, MIN_OFFSET_MINUTES } from '../utils/schedulerSolar.js';

export const INPUT_CLASSES =
  'bg-plex-bg border border-plex-border rounded px-2 py-1 text-xs text-plex-text';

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
      <label className="flex flex-col gap-1 text-xs text-plex-text-secondary" htmlFor={`${idPrefix}-offset`}>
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
      <label className="flex flex-col gap-1 text-xs text-plex-text-secondary" htmlFor={`${idPrefix}-event`}>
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
      <span className="text-xs text-plex-text-secondary basis-full">
        Whole minutes, {MIN_OFFSET_MINUTES} to {MAX_OFFSET_MINUTES}.
      </span>
      {offsetError && (
        <span
          id={`${idPrefix}-offset-error`}
          className="text-xs text-red-400 basis-full"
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

/**
 * The before/after next-fire summary and the explanatory note of the switch dialog.
 *
 * @param {object} props
 * @param {string} props.before - the "Next fire before" text
 * @param {string} props.after - the "Next fire after" text
 * @param {boolean} props.toCron - true when switching back to a fixed time
 */
export function SwitchSummary({ before, after, toCron }) {
  return (
    <>
      <dl className="text-xs text-plex-text-secondary flex flex-col gap-1" data-testid="switch-summary">
        <div>
          <dt className="inline text-plex-text-secondary">Next fire before: </dt>
          <dd className="inline" data-testid="switch-before">
            {before}
          </dd>
        </div>
        <div>
          <dt className="inline text-plex-text-secondary">Next fire after: </dt>
          <dd className="inline" data-testid="switch-after">
            {after}
          </dd>
        </div>
      </dl>
      <p className="text-xs text-plex-text-secondary">
        {toCron
          ? 'Switching back to a fixed time drops the sun-relative rule. Switching to sun-relative again starts from the plan\'s proposed rule, which you can edit before confirming.'
          : 'Switching back to a fixed time later drops this rule; the stored cron then runs the job.'}
      </p>
    </>
  );
}

SwitchSummary.propTypes = {
  before: PropTypes.string.isRequired,
  after: PropTypes.string.isRequired,
  toCron: PropTypes.bool.isRequired,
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
    <p className="text-xs text-red-400" role="alert" data-testid={testId}>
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
      className="flex flex-col gap-1 text-xs text-plex-text-secondary"
      htmlFor={`solar-edit-${jobKey}-cron`}
    >
      Fallback cron (UTC), used on any day the solar time cannot be computed
      <input
        id={`solar-edit-${jobKey}-cron`}
        type="text"
        value={cron}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={`${INPUT_CLASSES} tabular-nums w-full max-w-xs max-[639px]:min-h-11`}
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
 * @param {boolean} props.saveDisabled - true when Save must not fire
 * @param {Function} props.onSave - Save handler
 * @param {Function} props.onCancel - Cancel handler
 */
export function EditActions({ jobKey, saveDisabled, onSave, onCancel }) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={onSave}
        disabled={saveDisabled}
        className="text-xs text-green-400 hover:text-green-300 disabled:opacity-50 max-[639px]:min-h-11"
        data-testid={`save-btn-${jobKey}`}
      >
        Save
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="text-xs text-plex-text-secondary hover:text-plex-text max-[639px]:min-h-11"
        data-testid={`cancel-btn-${jobKey}`}
      >
        Cancel
      </button>
    </div>
  );
}

EditActions.propTypes = {
  jobKey: PropTypes.string.isRequired,
  saveDisabled: PropTypes.bool.isRequired,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
