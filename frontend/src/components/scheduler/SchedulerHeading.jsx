import PropTypes from 'prop-types';
import { STATUS_PAUSED, formatClock, getUKTimezoneLabel } from '../../utils/schedulerView.js';

/** The page meta line: "{n} jobs · UK time (GMT) · {n} paused · next scheduled: {name} at {HH:MM}". */
function metaText(jobs, summary) {
  const total = summary?.total ?? jobs.length;
  const paused = summary?.byStatus?.[STATUS_PAUSED] ?? jobs.filter((job) => job.status === STATUS_PAUSED).length;
  const parts = [`${total} ${total === 1 ? 'job' : 'jobs'}`, `UK time (${getUKTimezoneLabel()})`, `${paused} paused`];
  const next = summary?.nextScheduled;
  if (next) parts.push(`next scheduled: ${next.displayName} at ${formatClock(next.at)}`);
  return parts.join(' · ');
}

/**
 * The Scheduler's title and, once the jobs or the summary have arrived, its meta line. The title takes focus when the
 * control that opened a panel has gone ({@code usePanelReturnFocus} finds it by its test id).
 *
 * @param {object} props
 * @param {Array<object>} props.jobs the served jobs
 * @param {object|null} props.summary the served summary, or null
 * @param {boolean} props.loaded whether the jobs have loaded
 */
export default function SchedulerHeading({ jobs, summary, loaded }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h2
        tabIndex={-1}
        className="text-[26px] font-extrabold leading-tight text-ink focus-visible:outline-2 focus-visible:outline-focus"
        data-testid="scheduler-heading"
      >
        Scheduler
      </h2>
      {(loaded || summary != null) && (
        <p className="tabular-nums text-meta text-ink-3" data-testid="scheduler-meta">
          {metaText(jobs, summary)}
        </p>
      )}
    </div>
  );
}

SchedulerHeading.propTypes = {
  jobs: PropTypes.arrayOf(PropTypes.object).isRequired,
  summary: PropTypes.object,
  loaded: PropTypes.bool.isRequired,
};
