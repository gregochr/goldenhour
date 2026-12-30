import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import PanelSection from '../data/PanelSection.jsx';
import KvList from '../data/KvList.jsx';
import { SolarEditForm } from '../SolarScheduleControls.jsx';
import CronTimesEditor from './CronTimesEditor.jsx';
import EditorFooter from './EditorFooter.jsx';
import FixedDelayEditor from './FixedDelayEditor.jsx';
import { PANEL_EDIT_FORM_ATTR, PANEL_SAVE_OUT_ATTR } from '../../hooks/usePanelEscape.js';
import useFrozenCronModel from '../../hooks/useFrozenCronModel.js';
import { describeSolarRuleCompact, isForecastCycleJob } from '../../utils/schedulerSolar.js';
import { ReferenceValue } from './JobNextFires.jsx';
import {
  SCHEDULE_CRON,
  SCHEDULE_FIXED_DELAY,
  SCHEDULE_SOLAR,
  STATUS_OFF,
  describeCron,
  describeFixedDelay,
} from '../../utils/schedulerView.js';
import { saveFailureText } from '../../utils/schedulerEdit.js';
import { inputClass, textButtonClass } from '../users/userFormClasses.js';

/**
 * The inline editor for a cron or fixed-delay job: one field, and under it the cron's reading, live as it is typed.
 * Save is off while the field is blank (the server refuses that, and the form says so) or as stored.
 */
function InlineScheduleForm({ job, onSave, onCancel, onFailed }) {
  const isCron = job.scheduleType === SCHEDULE_CRON;
  const [value, setValue] = useState(isCron ? job.cronExpression : String(job.fixedDelayMs));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const root = useRef(null);
  const blank = !value.trim();
  const unchanged = value.trim() === (isCron ? job.cronExpression.trim() : String(job.fixedDelayMs));
  const blankId = `edit-blank-${job.jobKey}`;

  // Opening the editor replaces the row the reader pressed Edit on: put focus in its field.
  useEffect(() => {
    root.current?.querySelector('input')?.focus();
  }, []);

  const handleSave = async () => {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      await onSave(job, value);
    } catch (err) {
      const message = saveFailureText(job, err);
      setError(message);
      onFailed(message);
    } finally {
      // Whatever happened, the next press must reach the handler: a save that returns with the editor still open
      // (nothing sent) must not leave Save dead.
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <div
      ref={root}
      className="flex flex-col gap-2"
      {...{ [PANEL_EDIT_FORM_ATTR]: '', [PANEL_SAVE_OUT_ATTR]: saving ? '' : undefined }}
      data-testid={`inline-edit-${job.jobKey}`}
    >
      <label className="flex flex-col gap-1 text-xs text-ink-2" htmlFor={`edit-input-${job.jobKey}`}>
        {isCron ? 'Cron expression (UTC unless the job says otherwise)' : 'Delay in milliseconds'}
        <input
          id={`edit-input-${job.jobKey}`}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={saving}
          aria-invalid={blank}
          aria-describedby={blank ? blankId : undefined}
          aria-label={`${job.displayName} schedule`}
          className={`${inputClass} tabular-nums`}
          data-testid={`edit-input-${job.jobKey}`}
        />
      </label>
      {isCron && value && (
        <span className="text-xs text-ink-3" data-testid={`edit-reading-${job.jobKey}`}>
          {describeCron(value, job.timeZone)}
        </span>
      )}
      {blank && (
        <p id={blankId} className="text-xs text-danger" role="alert" data-testid={blankId}>
          Enter a cron expression; it cannot be blank.
        </p>
      )}
      <EditorFooter
        jobKey={job.jobKey}
        error={error}
        saveDisabled={blank || unchanged}
        saving={saving}
        onSave={handleSave}
        onCancel={onCancel}
      />
    </div>
  );
}

InlineScheduleForm.propTypes = {
  job: PropTypes.shape({
    jobKey: PropTypes.string.isRequired,
    displayName: PropTypes.string,
    scheduleType: PropTypes.string,
    cronExpression: PropTypes.string,
    fixedDelayMs: PropTypes.number,
    timeZone: PropTypes.string,
  }).isRequired,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  onFailed: PropTypes.func.isRequired,
};

/**
 * The editor an edit opens, by schedule type: the sun-relative form, the fixed-delay presets, the cron times editor
 * when {@code cronModel} was frozen for one, else (an hourly cron, or any cron describeCron cannot read as clock
 * times) the raw field.
 */
function ScheduleEditor({ job, cronModel, onCancel, onSolarSaved, onPartial, onInlineSave, onSolarSend, onLateFailure }) {
  // An editor still open says its own failure. One the reader has left (another job was opened) hands it up.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  const onFailed = (message) => { if (!open.current) onLateFailure(message); };

  if (job.scheduleType === SCHEDULE_SOLAR) {
    return (
      <div {...{ [PANEL_EDIT_FORM_ATTR]: '' }}>
        <SolarEditForm
          job={job}
          onCancel={onCancel}
          onSaved={onSolarSaved}
          onPartial={onPartial}
          onSend={onSolarSend}
          onFailed={onFailed}
        />
      </div>
    );
  }
  if (job.scheduleType === SCHEDULE_FIXED_DELAY) {
    return <FixedDelayEditor job={job} onSave={onInlineSave} onCancel={onCancel} onFailed={onFailed} />;
  }
  if (cronModel) {
    return (
      <CronTimesEditor job={job} model={cronModel} onSave={onInlineSave} onCancel={onCancel} onFailed={onFailed} />
    );
  }
  return <InlineScheduleForm job={job} onSave={onInlineSave} onCancel={onCancel} onFailed={onFailed} />;
}

ScheduleEditor.propTypes = {
  job: PropTypes.shape({
    jobKey: PropTypes.string.isRequired,
    scheduleType: PropTypes.string,
  }).isRequired,
  cronModel: PropTypes.object,
  onCancel: PropTypes.func.isRequired,
  onSolarSaved: PropTypes.func.isRequired,
  onPartial: PropTypes.func.isRequired,
  onInlineSave: PropTypes.func.isRequired,
  onSolarSend: PropTypes.func,
  onLateFailure: PropTypes.func.isRequired,
};

/** A sun-relative job's rows: the rule in words, what it is computed against, and the cron it falls back to. */
function solarRows(job, preview) {
  return [
    {
      label: 'Rule',
      testId: `solar-line-${job.jobKey}`,
      value: (
        <>
          <span data-testid={`solar-rule-${job.jobKey}`}>
            {describeSolarRuleCompact(job.solarEvent, job.solarOffsetMinutes) || 'Sun-relative rule incomplete'}
          </span>
          , never before 00:05 UK
        </>
      ),
    },
    { label: 'Reference', value: preview ? <ReferenceValue preview={preview} /> : null },
    {
      label: 'Fallback cron',
      testId: `solar-fallback-${job.jobKey}`,
      value: (
        <>
          <span className="tabular-nums text-row">{job.cronExpression}</span> (UTC){' '}
          <span className="text-ink-2">{describeCron(job.cronExpression)}</span>
        </>
      ),
    },
  ];
}

/** The one row of a cron or fixed-delay job. */
function inlineRows(job) {
  if (job.scheduleType !== SCHEDULE_CRON) {
    return [{ label: 'Schedule', value: describeFixedDelay(job.fixedDelayMs) }];
  }
  return [{
    label: 'Schedule',
    value: (
      <>
        <span className="tabular-nums text-row">{job.cronExpression}</span>{' '}
        <span className="text-ink-2">{describeCron(job.cronExpression, job.timeZone)}</span>
      </>
    ),
  }];
}

/**
 * The switch between a fixed time and a sun-relative one, offered while no editor is open: back to a fixed time for any
 * sun-relative job, and to sun-relative for a forecast cycle job. A job that is off cannot switch, and one on a cron
 * needs its preview entry first.
 */
function SwitchButton({ job, editing, preview, previewFailed, onSwitch }) {
  const isCron = job.scheduleType === SCHEDULE_CRON;
  const isSolar = job.scheduleType === SCHEDULE_SOLAR;
  // Any sun-relative job can go back to its cron; only the forecast cycles are offered the way in.
  if (!(isSolar || (isCron && isForecastCycleJob(job.jobKey))) || editing) return null;
  const previewEntry = preview?.jobs?.find((p) => p.jobKey === job.jobKey) ?? null;
  return (
    <button
      type="button"
      onClick={onSwitch}
      disabled={job.status === STATUS_OFF || (isCron && (!previewEntry || previewFailed))}
      className={`${textButtonClass} mt-3 -ml-1 disabled:opacity-50`}
      data-testid={`switch-btn-${job.jobKey}`}
    >
      {isCron ? 'Switch to sun-relative…' : 'Switch back to a fixed time…'}
    </button>
  );
}

SwitchButton.propTypes = {
  job: PropTypes.shape({
    jobKey: PropTypes.string.isRequired,
    scheduleType: PropTypes.string,
    status: PropTypes.string,
  }).isRequired,
  editing: PropTypes.bool.isRequired,
  preview: PropTypes.shape({ jobs: PropTypes.array }),
  previewFailed: PropTypes.bool.isRequired,
  onSwitch: PropTypes.func.isRequired,
};

/** A save's failure that arrived after its editor was left, said with its own job; not while an editor is open. */
function LateFailure({ jobKey, message, editing }) {
  if (!message || editing) return null;
  return (
    <p className="mt-2 text-xs text-danger" role="alert" data-testid={`schedule-failure-${jobKey}`}>
      {message}
    </p>
  );
}

LateFailure.propTypes = {
  jobKey: PropTypes.string.isRequired,
  message: PropTypes.string,
  editing: PropTypes.bool.isRequired,
};

/**
 * The panel's Schedule section: the rule in words, the fallback cron of a sun-relative job, the next fire, an Edit that
 * swaps in {@code SolarEditForm}, the cron times editor (daily and weekly clock crons), the fixed-delay presets or, for
 * any other cron, the raw cron field, and the switch between a fixed time and a
 * sun-relative one ({@code SwitchButton} says for which jobs).
 *
 * <p>⚠️ A job that is off in config shows no Edit and cannot be switched. A sun-relative job's editor never sends a fixed
 * delay (see {@code SolarEditForm}); an unrecognised schedule type can be neither edited nor switched, and says so.
 *
 * @param {object} props
 * @param {object} props.job the served job
 * @param {object|null} props.preview the solar preview, or null while it is unavailable
 * @param {boolean} props.previewFailed true when the preview could not be loaded
 * @param {boolean} props.editing whether this job's editor is open
 * @param {() => void} props.onEditStart opens the editor
 * @param {() => void} props.onEditCancel closes it without saving
 * @param {() => void} props.onSolarSaved called after a sun-relative rule was saved
 * @param {() => void} props.onPartial called when a solar edit saved the cron but not the rule (reload the job)
 * @param {(job: object, value: string, options?: {timeZone?: string}) => Promise<void>} props.onInlineSave saves a cron
 *   (with its {@code timeZone} from the cron editor) or a delay in milliseconds; rejects on failure
 * @param {() => void} [props.onSolarSend] told as Save is pressed in the sun-relative editor (the others save through
 *   {@code onInlineSave})
 * @param {(message: string) => void} [props.onLateFailure] told a save's failure when its editor has been left
 * @param {string|null} [props.saveFailure] such a failure, shown in this job's section
 * @param {() => void} props.onSwitch opens the schedule switch dialog
 * @param {import('react').ReactNode} [props.children] read-only extras drawn under the rule (the why, the next fires)
 */
export default function JobSchedule({
  job, preview = null, previewFailed = false, editing, onEditStart, onEditCancel, onSolarSaved, onPartial,
  onInlineSave, onSwitch, onSolarSend, onLateFailure = () => {}, saveFailure = null, children = null,
}) {
  const isSolar = job.scheduleType === SCHEDULE_SOLAR;
  const recognised = isSolar || job.scheduleType === SCHEDULE_CRON || job.scheduleType === SCHEDULE_FIXED_DELAY;
  const cronModel = useFrozenCronModel(job, editing);

  // Leaving the editor unmounts it, and with it the Edit button the reader pressed: hand focus to the new one.
  const editButton = useRef(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  // A job that is off in config cannot be edited: Job actions says what it requires, so no dead Edit is drawn.
  const editAction = recognised && !editing && job.status !== STATUS_OFF ? (
    <button
      type="button"
      ref={editButton}
      onClick={onEditStart}
      className={textButtonClass}
      data-testid={`edit-btn-${job.jobKey}`}
    >
      Edit
    </button>
  ) : null;

  let body;
  if (!recognised) {
    body = (
      <p className="text-ctl text-caution" data-testid={`unrecognised-${job.jobKey}`}>
        Unrecognised schedule type: {job.scheduleType || '(none)'}. This job cannot be edited here.
      </p>
    );
  } else if (editing) {
    body = (
      <ScheduleEditor
        job={job}
        cronModel={cronModel}
        onCancel={onEditCancel}
        onSolarSaved={onSolarSaved}
        onPartial={onPartial}
        onInlineSave={onInlineSave}
        onSolarSend={onSolarSend}
        onLateFailure={onLateFailure}
      />
    );
  } else {
    const rows = isSolar ? solarRows(job, preview) : inlineRows(job);
    body = <KvList items={rows} testId={`schedule-kv-${job.jobKey}`} />;
  }

  return (
    <PanelSection label="Schedule" action={editAction} testId="scheduler-panel-schedule">
      {body}
      <LateFailure jobKey={job.jobKey} message={saveFailure} editing={editing} />
      {children}
      <SwitchButton
        job={job}
        editing={editing}
        preview={preview}
        previewFailed={previewFailed}
        onSwitch={onSwitch}
      />
    </PanelSection>
  );
}

JobSchedule.propTypes = {
  job: PropTypes.shape({
    jobKey: PropTypes.string.isRequired,
    scheduleType: PropTypes.string,
    status: PropTypes.string,
    cronExpression: PropTypes.string,
    timeZone: PropTypes.string,
    solarEvent: PropTypes.string,
    solarOffsetMinutes: PropTypes.number,
    fixedDelayMs: PropTypes.number,
    nextFireTime: PropTypes.string,
  }).isRequired,
  preview: PropTypes.shape({
    referencePoint: PropTypes.object,
    generatedAt: PropTypes.string,
    jobs: PropTypes.array,
  }),
  previewFailed: PropTypes.bool,
  editing: PropTypes.bool.isRequired,
  onEditStart: PropTypes.func.isRequired,
  onEditCancel: PropTypes.func.isRequired,
  onSolarSaved: PropTypes.func.isRequired,
  onPartial: PropTypes.func.isRequired,
  onInlineSave: PropTypes.func.isRequired,
  onSwitch: PropTypes.func.isRequired,
  onSolarSend: PropTypes.func,
  onLateFailure: PropTypes.func,
  saveFailure: PropTypes.string,
  children: PropTypes.node,
};
