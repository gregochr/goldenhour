import PropTypes from 'prop-types';
import EditorFooter from './EditorFooter.jsx';
import useCronFields from '../../hooks/useCronFields.js';
import useCronProposal from '../../hooks/useCronProposal.js';
import useCronSave from '../../hooks/useCronSave.js';
import { PANEL_EDIT_FORM_ATTR, PANEL_SAVE_OUT_ATTR } from '../../hooks/usePanelEscape.js';
import { DAY_CODES, DAY_LABELS, neighboursText } from '../../utils/schedulerEdit.js';
import { describeCron } from '../../utils/schedulerView.js';
import { inputClass } from '../users/userFormClasses.js';

/** A weekly job's day toggles, Monday first. */
function DayToggles({ jobKey, days, disabled, onToggle }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days" data-testid={`cron-days-${jobKey}`}>
      {DAY_CODES.map((code) => {
        const on = days.includes(code);
        return (
          <button
            key={code}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onToggle(code)}
            className={`cursor-pointer rounded border px-2.5 py-1 tabular-nums text-meta focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-60 max-[639px]:min-h-11 max-[639px]:min-w-11 ${
              on ? 'border-on bg-on/10 text-ink' : 'border-edge text-ink-2 hover:text-ink'
            }`}
            data-testid={`cron-day-${jobKey}-${code.toLowerCase()}`}
          >
            {DAY_LABELS[code]}
          </button>
        );
      })}
    </div>
  );
}

DayToggles.propTypes = {
  jobKey: PropTypes.string.isRequired,
  days: PropTypes.arrayOf(PropTypes.string).isRequired,
  disabled: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
};

/**
 * The server's reading of the proposal, in one polite live region that stays mounted: its refusal or the failed check,
 * or the cron in words with its neighbours.
 */
function ServerReading({ jobKey, id, notice, refused, reading }) {
  return (
    <div id={id} aria-live="polite" className="flex flex-col gap-2" data-testid={`cron-live-${jobKey}`}>
      {notice && (
        <p
          className={`text-xs ${refused ? 'text-danger' : 'text-caution'}`}
          data-testid={`cron-notice-${jobKey}`}
        >
          {notice}
        </p>
      )}
      {reading && (
        <>
          <p className="text-xs text-ink-3" data-testid={`cron-reading-${jobKey}`}>
            {describeCron(reading.cronExpression, reading.timeZone)}
          </p>
          <p className="text-xs text-ink-2" data-testid={`cron-neighbours-${jobKey}`}>
            {neighboursText(reading.neighbours)}
          </p>
        </>
      )}
    </div>
  );
}

ServerReading.propTypes = {
  jobKey: PropTypes.string.isRequired,
  id: PropTypes.string.isRequired,
  notice: PropTypes.string,
  refused: PropTypes.bool.isRequired,
  reading: PropTypes.shape({
    cronExpression: PropTypes.string,
    timeZone: PropTypes.string,
    neighbours: PropTypes.array,
  }),
};

/**
 * The editor for a cron job that fires at daily or weekly clock times (scheduler-redesign-plan.md S4b, D8): UK
 * times typed comma-separated, and for a weekly job day toggles. The times go to {@code schedule-preview}; the
 * server builds the cron, and Save sends <em>that</em> cron with {@code timeZone: Europe/London}. The client never
 * converts a UK time to a cron field.
 *
 * <p>A job still on UTC says so above Save: saving moves it to UK time. A job already on UK time with the times and days
 * as stored has nothing to save, so Save is off; a UTC job with unchanged times may save (that is the conversion).
 *
 * <p>Save is off while the proposal is mistyped, not yet checked, or refused by the server (its sentence is shown,
 * for instance for times that do not share one minute). If the check itself failed ("Couldn't check this schedule.")
 * Save stays on: pressing it asks the server once more, and the save goes ahead with the cron that answer builds.
 *
 * @param {object} props
 * @param {object} props.job the served job
 * @param {{times: string[], days: string[]|null}} props.model the stored schedule in UK time ({@code days} null
 *   for a daily job, which shows no day toggles)
 * @param {(job: object, cron: string, options: {timeZone: string}) => Promise<void>} props.onSave saves the cron;
 *   rejects on failure
 * @param {() => void} props.onCancel closes the editor
 * @param {(message: string) => void} [props.onFailed] told why a press of Save saved nothing
 */
export default function CronTimesEditor({ job, model, onSave, onCancel, onFailed = undefined }) {
  const { rootRef, text, days, messageIdle, handleText, handleBlur, toggleDay } = useCronFields(model);
  const {
    clientMessage, body, status, preview, refused, ready, onUtc, blocked, shownMessage, serverNotice,
  } = useCronProposal({ job, model, text, days, messageIdle });
  const { saving, error, save } = useCronSave({ job, status, preview, body, onSave, onFailed });

  const handleSave = async () => {
    if (!blocked) await save();
  };

  const inputId = `cron-times-${job.jobKey}`;
  const messageId = `cron-message-${job.jobKey}`;
  const liveId = `cron-live-${job.jobKey}`;
  return (
    <div
      ref={rootRef}
      className="flex flex-col gap-2"
      {...{ [PANEL_EDIT_FORM_ATTR]: '', [PANEL_SAVE_OUT_ATTR]: saving ? '' : undefined }}
      data-testid={`cron-edit-${job.jobKey}`}
    >
      <label className="flex flex-col gap-1 text-xs text-ink-2" htmlFor={inputId}>
        Times (UK time), comma-separated
        <input
          id={inputId}
          type="text"
          value={text}
          onChange={(e) => handleText(e.target.value)}
          onBlur={handleBlur}
          disabled={saving}
          aria-invalid={clientMessage != null || refused}
          aria-describedby={`${messageId} ${liveId}`}
          className={`${inputClass} tabular-nums`}
          data-testid={`cron-times-${job.jobKey}`}
        />
      </label>
      {model.days != null && <DayToggles jobKey={job.jobKey} days={days} disabled={saving} onToggle={toggleDay} />}
      <div id={messageId} role="status" className="text-xs text-danger" data-testid={`cron-message-${job.jobKey}`}>
        {shownMessage}
      </div>
      {status === 'pending' && body != null && (
        <p className="text-xs text-ink-3" aria-hidden="true" data-testid={`cron-checking-${job.jobKey}`}>
          Checking&hellip;
        </p>
      )}
      <ServerReading
        jobKey={job.jobKey}
        id={liveId}
        notice={serverNotice}
        refused={refused}
        reading={ready ? preview : null}
      />
      <p className="text-xs text-ink-3" data-testid={`cron-note-${job.jobKey}`}>
        Saved times are UK time and follow the clocks.
      </p>
      {onUtc && (
        <p className="text-xs text-caution" data-testid={`cron-utc-notice-${job.jobKey}`}>
          This job runs on UTC today. Saving moves it to UK time, so its fires follow the clocks.
        </p>
      )}
      <EditorFooter
        jobKey={job.jobKey}
        error={error}
        saveDisabled={blocked}
        saving={saving}
        onSave={handleSave}
        onCancel={onCancel}
      />
    </div>
  );
}

CronTimesEditor.propTypes = {
  job: PropTypes.shape({
    jobKey: PropTypes.string.isRequired,
    displayName: PropTypes.string,
    timeZone: PropTypes.string,
  }).isRequired,
  model: PropTypes.shape({
    times: PropTypes.arrayOf(PropTypes.string).isRequired,
    days: PropTypes.arrayOf(PropTypes.string),
  }).isRequired,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  onFailed: PropTypes.func,
};
