import PropTypes from 'prop-types';
import SeasonIcon from '../shared/SeasonIcon.jsx';
import { dateInWords } from '../../utils/seasonAdmin.js';

const BUTTON = 'btn-secondary text-sm phone:min-h-11 aria-disabled:opacity-50 aria-disabled:cursor-default';

/** "Out now" or "Over": sets today, or clears the current report. */
function ReportButton({ on, label, name, onPress, busy, testId }) {
  return (
    <button
      type="button"
      className={BUTTON}
      onClick={busy ? undefined : onPress}
      aria-disabled={busy || undefined}
      aria-label={on ? `Clear “${label}” for ${name}` : `${label}: ${name}`}
      data-testid={testId}
    >
      {on ? `Clear “${label}”` : label}
    </button>
  );
}

ReportButton.propTypes = {
  on: PropTypes.bool.isRequired,
  label: PropTypes.string.isRequired,
  name: PropTypes.string.isRequired,
  onPress: PropTypes.func.isRequired,
  busy: PropTypes.bool.isRequired,
  testId: PropTypes.string.isRequired,
};

/**
 * One season in the list: what it is, its usual dates, its current reports and what can be done with it.
 *
 * @param {object} props
 * @param {object} props.season the admin row
 * @param {boolean} props.busy a write is out
 * @param {string} props.error the last refusal about this season
 * @param {(patch: object) => void} props.onChange saves the row with some values changed
 * @param {() => void} props.onEdit
 * @param {() => void} props.onDelete
 * @param {string} props.today the UK date
 */
export default function SeasonRow({ season, busy, error = '', onChange, onEdit, onDelete, today }) {
  // Which reports still count is the server's answer: a December report can still stand in January.
  const out = season.currentOutOn;
  const over = season.currentOverOn;
  // A new "out" after an "over" that has been reached drops that "over", which would otherwise refuse it.
  const outNow = () => ({ outOn: today, ...(season.overOn && season.overOn <= today ? { overOn: null } : {}) });
  const count = season.placeCount === 1 ? '1 place' : `${season.placeCount} places`;
  return (
    <li className="flex flex-col gap-2 border-b border-line py-3 last:border-b-0" data-testid={`season-row-${season.code}`}>
      <div className="flex items-start gap-2">
        <SeasonIcon icon={season.icon} className="mt-1 size-4 shrink-0 text-ink-2" />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="text-sm font-semibold text-ink">
            {season.label}
            {!season.enabled && <span className="ml-2 inline-block font-normal text-ink-3">Switched off</span>}
          </p>
          <p className="text-xs text-ink-2">{`${season.when} · ${count}`}</p>
          {out && <p className="text-xs text-ink-2" data-testid={`season-out-${season.code}`}>{`Reported out on ${dateInWords(out)}`}</p>}
          {over && <p className="text-xs text-ink-2" data-testid={`season-over-${season.code}`}>{`Reported over on ${dateInWords(over)}`}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <ReportButton
          on={Boolean(out)}
          label="Out now"
          name={season.label}
          busy={busy}
          onPress={() => onChange(out ? { outOn: null } : outNow())}
          testId={`season-out-now-${season.code}`}
        />
        <ReportButton
          on={Boolean(over)}
          label="Over"
          name={season.label}
          busy={busy}
          onPress={() => onChange({ overOn: over ? null : today })}
          testId={`season-over-now-${season.code}`}
        />
        <button
          type="button"
          className={BUTTON}
          onClick={busy ? undefined : () => onChange({ enabled: !season.enabled })}
          aria-disabled={busy || undefined}
          aria-label={`${season.enabled ? 'Switch off' : 'Switch on'} ${season.label}`}
          data-testid={`season-toggle-${season.code}`}
        >
          {season.enabled ? 'Switch off' : 'Switch on'}
        </button>
        <button type="button" className={BUTTON} onClick={onEdit} aria-label={`Edit ${season.label}`} data-testid={`season-edit-${season.code}`}>
          Edit
        </button>
        <button type="button" className={BUTTON} onClick={onDelete} aria-label={`Delete ${season.label}`} data-testid={`season-delete-${season.code}`}>
          Delete
        </button>
      </div>
      {error && <p className="text-xs text-danger" role="alert" data-testid={`season-error-${season.code}`}>{error}</p>}
    </li>
  );
}

SeasonRow.propTypes = {
  season: PropTypes.object.isRequired,
  busy: PropTypes.bool.isRequired,
  error: PropTypes.string,
  onChange: PropTypes.func.isRequired,
  onEdit: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  today: PropTypes.string.isRequired,
};
