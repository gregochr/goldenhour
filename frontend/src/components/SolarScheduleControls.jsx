import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import ConfirmDialog from './shared/ConfirmDialog.jsx';
import SunOffsetField from './scheduler/SunOffsetField.jsx';
import { SLIDER_MIN, snapToGrid } from '../utils/schedulerEdit.js';
import { switchScheduleType, updateJobSchedule } from '../api/schedulerApi.js';
import { isForecastCycleJob, validateOffset } from '../utils/schedulerSolar.js';
import {
  AlertLine,
  CronField,
  EditActions,
  RuleFields,
  SwitchSummary,
} from './SolarScheduleControlsParts.jsx';
import {
  cronErrorFor,
  cronNeedsSave,
  errorMessage,
  isEditChanged,
  partialSaveMessage,
  ruleNeedsSave,
  storedOffsetOf,
  switchAfterText,
  switchBeforeText,
  switchRequestBody,
} from './solarScheduleControlsModel.js';
import { PANEL_SAVE_OUT_ATTR } from '../hooks/usePanelEscape.js';

/**
 * The confirmation step for switching a forecast cycle job between a fixed time and a
 * sun-relative one. Nothing is sent until the confirm button is pressed; a rejected request keeps
 * the dialog open and shows the server's sentence.
 *
 * <p>The "after" time is quoted from the preview only when the rule being confirmed is the
 * preview's own rule: the preview cannot know a rule the admin has just edited, so for one the
 * dialog says so rather than guess.
 *
 * @param {object} props
 * @param {object} props.job - the scheduler job row
 * @param {object|null} props.previewJob - this job's entry in the solar preview, if loaded
 * @param {string} props.cronWords - the job's stored cron in words (UK time)
 * @param {Function} props.onCancel - closes the dialog
 * @param {Function} props.onSwitched - called after the switch succeeded
 * @param {Function} [props.onSend] - told as the switch is confirmed
 * @param {Function} [props.onFailed] - told a failed switch's sentence
 */
export function ScheduleSwitchDialog({ job, previewJob, cronWords, onCancel, onSwitched, onSend, onFailed }) {
  const toCron = job.scheduleType === 'SOLAR_OFFSET';
  const isCycle = isForecastCycleJob(job.jobKey);
  const [event, setEvent] = useState(previewJob?.solarEvent ?? 'SUNRISE');
  const [offset, setOffset] = useState(String(previewJob?.offsetMinutes ?? ''));
  const [error, setError] = useState(null);
  const sending = useRef(false);
  // The ref is the double-press guard; this mirror lets the dialog's Back mode follow it (a render reads it).
  const [busy, setBusy] = useState(false);
  // "Now" is read once, when the dialog opens: the after-time is quoted against that moment.
  const [openedAt] = useState(() => Date.now());

  const check = toCron ? { ok: true } : validateOffset(offset);
  const before = switchBeforeText(job.nextFireTime);
  const after = switchAfterText({ toCron, check, previewJob, event, openedAt, cronWords });

  const handleConfirm = async () => {
    if (sending.current) return;
    if (!check.ok) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    onSend?.();
    try {
      await switchScheduleType(job.jobKey, switchRequestBody(toCron, event, check));
      onSwitched();
    } catch (err) {
      const message = errorMessage(err, `Failed to switch ${job.jobKey}.`);
      setError(message);
      onFailed?.(message);
      sending.current = false;
      setBusy(false);
    }
  };

  const title = toCron ? 'Switch back to a fixed time?' : 'Switch to a sun-relative time?';
  return (
    <ConfirmDialog
      title={title}
      message={isCycle
        ? `This changes when the production forecast cycle "${job.displayName}" runs.`
        : `This changes when "${job.displayName}" runs.`}
      confirmLabel={toCron ? 'Switch to fixed time' : 'Switch to sun-relative'}
      onConfirm={handleConfirm}
      onCancel={onCancel}
      busy={busy}
    >
      {!toCron && (
        <RuleFields
          idPrefix="switch"
          event={event}
          offset={offset}
          onEvent={setEvent}
          onOffset={setOffset}
          offsetError={check.ok ? null : check.message}
        />
      )}
      <SwitchSummary before={before} after={after} toCron={toCron} oneWay={!isCycle} />
      {error && <AlertLine testId="switch-error" text={error} />}
    </ConfirmDialog>
  );
}

ScheduleSwitchDialog.propTypes = {
  job: PropTypes.shape({
    jobKey: PropTypes.string.isRequired,
    displayName: PropTypes.string,
    scheduleType: PropTypes.string,
    nextFireTime: PropTypes.string,
  }).isRequired,
  previewJob: PropTypes.shape({
    solarEvent: PropTypes.string,
    offsetMinutes: PropTypes.number,
    today: PropTypes.shape({
      fallback: PropTypes.bool,
      fallbackReason: PropTypes.string,
    }),
  }),
  cronWords: PropTypes.string,
  onCancel: PropTypes.func.isRequired,
  onSwitched: PropTypes.func.isRequired,
  onSend: PropTypes.func,
  onFailed: PropTypes.func,
};

/**
 * Inline editor for a sun-relative job: its event, its offset and its fallback cron.
 *
 * <p>⚠️ Never sends {@code fixedDelayMs}: a solar row has no fixed delay, and the scheduler would
 * read {@code 0} as an invalid one. The rule goes through the schedule-type endpoint; the fallback
 * cron, when changed, goes through the schedule endpoint with the cron alone. The cron is saved
 * first so a bad one (a 400) leaves the rule untouched.
 *
 * @param {object} props
 * @param {object} props.job - the scheduler job row (a SOLAR_OFFSET one)
 * @param {Function} props.onCancel - closes the editor
 * @param {Function} props.onSaved - called after a successful save
 * @param {Function} props.onPartial - called when the cron was saved but the rule was not
 * @param {Function} [props.onSend] - told as Save is pressed
 * @param {Function} [props.onFailed] - told a failed save's sentence
 */
export function SolarEditForm({ job, onCancel, onSaved, onPartial, onSend, onFailed }) {
  const [event, setEvent] = useState(job.solarEvent === 'SUNSET' ? 'SUNSET' : 'SUNRISE');
  // The stored offset stays exactly as stored until the admin moves the slider or changes the event; with none stored the
  // slider starts at its minimum, and says so.
  const stored = storedOffsetOf(job);
  const [offset, setOffset] = useState(stored ?? SLIDER_MIN);
  const [saving, setSaving] = useState(false);
  const [cron, setCron] = useState(job.cronExpression || '');
  const [error, setError] = useState(null);
  const sending = useRef(false);
  const root = useRef(null);
  const check = validateOffset(offset);
  const cronError = cronErrorFor(cron);
  const changed = isEditChanged(job, event, offset, stored, cron);
  const saveDisabled = !check.ok || Boolean(cronError) || !changed;
  const handleEvent = (next) => {
    setEvent(next);
    setOffset((current) => snapToGrid(current));
  };

  // Opening the editor replaces the row the reader pressed Edit on: put focus in its first field.
  useEffect(() => {
    root.current?.querySelector('input, select')?.focus();
  }, []);

  const handleSave = async () => {
    if (sending.current || saveDisabled) return;
    sending.current = true;
    setSaving(true);
    setError(null);
    onSend?.();
    let cronSaved = false;
    try {
      if (cronNeedsSave(job, cron)) {
        await updateJobSchedule(job.jobKey, { cronExpression: cron.trim() });
        cronSaved = true;
      }
      if (ruleNeedsSave(job, event, check)) {
        await switchScheduleType(job.jobKey, {
          scheduleType: 'SOLAR_OFFSET',
          solarEvent: event,
          solarOffsetMinutes: check.value,
        });
      }
      onSaved();
      setSaving(false);
    } catch (err) {
      const message = errorMessage(err, `Failed to update ${job.jobKey}.`);
      const sentence = cronSaved ? partialSaveMessage(message) : message;
      setError(sentence);
      if (cronSaved) onPartial();
      onFailed?.(sentence);
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <div
      ref={root}
      className="flex flex-col gap-2"
      {...{ [PANEL_SAVE_OUT_ATTR]: saving ? '' : undefined }}
      data-testid={`solar-edit-${job.jobKey}`}
    >
      <SunOffsetField
        idPrefix={`solar-edit-${job.jobKey}`}
        jobKey={job.jobKey}
        event={event}
        offset={offset}
        storedOffset={stored}
        offsetError={check.ok ? null : check.message}
        disabled={saving}
        onEvent={handleEvent}
        onOffset={setOffset}
      />
      <CronField jobKey={job.jobKey} cron={cron} disabled={saving} onChange={setCron} />
      {cronError && <AlertLine testId={`solar-edit-${job.jobKey}-cron-error`} text={cronError} />}
      {error && <AlertLine testId={`solar-edit-${job.jobKey}-error`} text={error} />}
      <EditActions jobKey={job.jobKey} saveDisabled={saveDisabled} saving={saving} onSave={handleSave} onCancel={onCancel} />
    </div>
  );
}

SolarEditForm.propTypes = {
  job: PropTypes.shape({
    jobKey: PropTypes.string.isRequired,
    solarEvent: PropTypes.string,
    solarOffsetMinutes: PropTypes.number,
    cronExpression: PropTypes.string,
  }).isRequired,
  onCancel: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
  onPartial: PropTypes.func.isRequired,
  onSend: PropTypes.func,
  onFailed: PropTypes.func,
};
