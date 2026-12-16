import React from 'react';
import PropTypes from 'prop-types';

const STATE_BADGES = {
  PENDING: { label: 'Pending', color: 'bg-chip text-ink' },
  FETCHING_WEATHER: { label: 'Weather', color: 'bg-tide/20 text-tide-pale' },
  FETCHING_CLOUD: { label: 'Cloud', color: 'bg-tide/30 text-tide-pale' },
  FETCHING_TIDES: { label: 'Tides', color: 'bg-tide/40 text-tide-pale' },
  EVALUATING: { label: 'Evaluating', color: 'bg-verdict-marginal/25 text-badge-maybe' },
  COMPLETE: { label: 'Complete', color: 'bg-ok/25 text-ok' },
  FAILED: { label: 'Failed', color: 'bg-verdict-standdown text-danger-2' },
  SKIPPED: { label: 'Skipped', color: 'bg-chip text-ink-2' },
  TRIAGED: { label: 'Triaged', color: 'bg-ink-4 text-ink' },
};

/**
 * Individual task row within the RunProgressPanel.
 * Shows location name, date, target type, state badge, and optional error tooltip.
 *
 * @param {object} props - Component props.
 * @param {object} props.task - Task snapshot from SSE.
 * @param {string} props.task.locationName - Location name.
 * @param {string} props.task.targetDate - Target date (ISO).
 * @param {string} props.task.targetType - SUNRISE, SUNSET, or HOURLY.
 * @param {string} props.task.state - Current FSM state.
 * @param {string|null} props.task.errorMessage - Error message if failed.
 */
const RunProgressRow = ({ task }) => {
  const badge = STATE_BADGES[task.state] || STATE_BADGES.PENDING;

  return (
    <div className="py-1 px-2 text-xs" data-testid="run-progress-row">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-ink truncate font-medium">{task.locationName}</span>
          <span className="text-ink-3">{task.targetDate}</span>
          <span className="text-ink-3">{task.targetType}</span>
        </div>
        <span
          className={`inline-block px-2 py-0.5 rounded text-xs font-medium shrink-0 ${badge.color}`}
          title={task.errorMessage || undefined}
        >
          {badge.label}
        </span>
      </div>
      {task.state === 'FAILED' && task.errorMessage && (
        <div className="text-danger truncate mt-0.5 pl-1 text-kicker">
          {task.errorMessage}
        </div>
      )}
    </div>
  );
};

RunProgressRow.propTypes = {
  task: PropTypes.shape({
    taskKey: PropTypes.string.isRequired,
    locationName: PropTypes.string.isRequired,
    targetDate: PropTypes.string.isRequired,
    targetType: PropTypes.string.isRequired,
    state: PropTypes.string.isRequired,
    errorMessage: PropTypes.string,
  }).isRequired,
};

export default RunProgressRow;
