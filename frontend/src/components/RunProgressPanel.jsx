import React from 'react';
import PropTypes from 'prop-types';
import RunProgressRow from './RunProgressRow';
import { completedWithFailures, stoppedEarly } from '../utils/runOutcome.js';
import useRunProgress from '../hooks/useRunProgress.js';
import { groupTasks, progressFigures } from '../utils/runProgressFigures.js';

const RUN_EXPIRED ="This run's progress is no longer available.";

/** The word shown after the title of a finished run. */
const statusWord = (payload) => {
  if (payload?.status === 'FAILED') return '(Failed)';
  if (stoppedEarly(payload)) return '(Stopped early)';
  return completedWithFailures(payload) ? '(Completed with failures)' : '(Complete)';
};

/** The title line with the run's phase or status word, then its seconds and finished-over-total count. */
function ProgressHeader({ summary, complete, figures }) {
  const {
    total, completed, failed, skipped, triaged, phase, elapsedSec, durationSec,
  } = figures;
  const phaseText = phase ? `(${phase.replace(/_/g, ' ')})` : '';
  return (
    <div className="flex items-center justify-between">
      <p
        className="text-xs font-semibold text-ink-3 "
      >
        Run Progress{' '}
        {complete ? (
          // The only text that says a kept panel has finished, so it is not the muted colour.
          <span className="text-ink-2" data-testid="run-progress-status">
            {statusWord(summary)}
          </span>
        ) : phaseText}
      </p>
      <p className="text-xs text-ink-3">
        {complete ? `${durationSec || elapsedSec}s` : `${elapsedSec}s`}
        {/* A run that failed before it had any task has no count to show: "0/0" would read as a result. */}
        {!(complete && total === 0) && ` | ${completed + failed + skipped + triaged}/${total}`}
      </p>
    </div>
  );
}

ProgressHeader.propTypes = {
  summary: PropTypes.object,
  complete: PropTypes.bool.isRequired,
  figures: PropTypes.object.isRequired,
};

/** The stacked bar: complete, in progress, failed, skipped and triaged shares, each drawn only when above zero. */
function ProgressBar({ figures }) {
  const {
    pctComplete, pctInProgress, pctFailed, pctSkipped, pctTriaged,
  } = figures;
  return (
    <div className="w-full h-2 bg-chip rounded-full overflow-hidden flex">
      {pctComplete > 0 && (
        <div className="bg-ok h-full" style={{ width: `${pctComplete}%` }} />
      )}
      {pctInProgress > 0 && (
        <div className="bg-tide h-full" style={{ width: `${pctInProgress}%` }} />
      )}
      {pctFailed > 0 && (
        <div className="bg-danger h-full" style={{ width: `${pctFailed}%` }} />
      )}
      {pctSkipped > 0 && (
        <div className="bg-edge h-full" style={{ width: `${pctSkipped}%` }} />
      )}
      {pctTriaged > 0 && (
        <div className="bg-ink-4 h-full" style={{ width: `${pctTriaged}%` }} />
      )}
    </div>
  );
}

ProgressBar.propTypes = { figures: PropTypes.object.isRequired };

/** The counts in words under the bar, each only when above zero. */
function ProgressCounts({ figures }) {
  const {
    completed, inProgress, pending, triaged, failed, skipped,
  } = figures;
  return (
    <div className="flex flex-wrap gap-3 text-xs">
      {completed > 0 && <span className="text-ok">{completed} complete</span>}
      {inProgress > 0 && <span className="text-tide">{inProgress} in progress</span>}
      {pending > 0 && <span className="text-ink-3">{pending} pending</span>}
      {triaged > 0 && <span className="text-ink-2">{triaged} triaged</span>}
      {failed > 0 && <span className="text-danger">{failed} failed</span>}
      {skipped > 0 && <span className="text-ink-3">{skipped} skipped</span>}
    </div>
  );
}

ProgressCounts.propTypes = { figures: PropTypes.object.isRequired };

/** The scrolling task list, one block per place. */
function ProgressTaskList({ tasks }) {
  return (
    <div className="max-h-64 overflow-y-auto divide-y divide-line/30">
      {Object.entries(groupTasks(tasks)).map(([locName, locTasks]) => (
        <div key={locName}>
          {locTasks.map((task) => (
            <RunProgressRow key={task.taskKey} task={task} />
          ))}
        </div>
      ))}
    </div>
  );
}

ProgressTaskList.propTypes = { tasks: PropTypes.object.isRequired };

/**
 * Live progress panel for a forecast run. Subscribes to SSE and displays
 * per-location task states with a summary progress bar.
 *
 * <p>Who decides whether the panel stays: the panel, from the completion payload ({@code needsAttention} in {@code utils/runOutcome.js}:
 * its {@code failed} count, or a FAILED/PARTIAL status or a {@code reason}, which a run that failed
 * before it had any task carries instead). A run with none of these removes itself through
 * {@code onAutoClear}; one that needs attention stays, with its failed places and the run's reason,
 * until the admin presses Dismiss or the parent replaces it. Both happen inside this component, so
 * the parent never unmounts it in the tick it completes.
 *
 * <p>The status word after a finished run's title follows the payload: "(Failed)" for FAILED,
 * "(Stopped early)" for a PARTIAL run that carries a reason ({@code stoppedEarly}), "(Completed with
 * failures)" for a run that finished with some places failed and was neither
 * ({@code completedWithFailures}), otherwise "(Complete)".
 *
 * <p>The server replays {@code run-complete} to a subscriber that arrives after the run finished, so
 * a panel remounted after a tab switch completes exactly as a live one does; and tells a subscriber
 * to a run it no longer holds {@code run-expired}, which shows one line and Dismiss.
 *
 * <p>The callbacks are held in refs so the subscription depends on {@code jobRunId} alone: a parent
 * that re-renders (and passes new inline functions) must not re-open the stream. The parent keys this
 * component by run id, so one instance only ever follows one run.
 *
 * @param {object} props - Component props.
 * @param {number} props.jobRunId - The job run ID to track.
 * @param {function} [props.onComplete] - Called with the completion payload when the run completes,
 *   to refresh the job runs grid.
 * @param {function} [props.onAutoClear] - Called when the run completes with no failures: remove me.
 * @param {function} [props.onDismiss] - Called by the Dismiss button.
 */
const RunProgressPanel = ({
  jobRunId, onComplete, onAutoClear, onDismiss,
}) => {
  const {
    tasks, summary, complete, expired, reason,
  } = useRunProgress(jobRunId, onComplete, onAutoClear);
  const figures = progressFigures(summary);

  return (
    <div className="card space-y-3" data-testid="run-progress-panel" role="region" aria-label="Run progress">
      <ProgressHeader summary={summary} complete={complete} figures={figures} />
      <ProgressBar figures={figures} />
      <ProgressCounts figures={figures} />

      {/* Why the run failed as a whole, when the server says so. `reason` is set only by the completion
          payload, in the same handler that sets `complete`, so it needs no separate guard. role="alert"
          because it answers a run the admin started and is not otherwise announced. */}
      {reason && (
        <p className="text-xs text-danger" role="alert" data-testid="run-progress-reason">
          {reason}
        </p>
      )}

      <ProgressTaskList tasks={tasks} />

      {expired && (
        <p className="text-xs text-ink-2" data-testid="run-progress-expired">
          {RUN_EXPIRED}
        </p>
      )}

      {(complete || expired) && onDismiss && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={onDismiss}
            data-testid="run-progress-dismiss"
          >
            Dismiss run progress
          </button>
        </div>
      )}
    </div>
  );
};

RunProgressPanel.propTypes = {
  jobRunId: PropTypes.number.isRequired,
  onComplete: PropTypes.func,
  onAutoClear: PropTypes.func,
  onDismiss: PropTypes.func,
};

export default RunProgressPanel;
