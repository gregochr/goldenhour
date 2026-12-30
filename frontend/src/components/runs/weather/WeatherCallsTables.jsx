import { useId, useState } from 'react';
import PropTypes from 'prop-types';
import Chevron from '../../shared/Chevron.jsx';
import { dayBreakdown, dayNotes, formatCalls, formatShare } from '../../../utils/runsWeather.js';
import { formatDay } from '../../../utils/travelDays.js';

const HEAD = 'border-b border-line pb-2 text-kicker font-semibold text-ink-3';
const CELL = 'border-b border-line/60 py-2 align-top';

/**
 * The chart's text equivalent: every day of the range, newest first, with its total, its groups and its notes. Behind
 * a disclosure so the page stays short. A day with no count says so, never zero.
 *
 * @param {object} props
 * @param {Array<object>} props.daily the served days, oldest first
 * @param {number} props.dailyLimit the served daily allowance
 */
export function DailyFigures({ daily, dailyLimit }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mt-3">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-between gap-2 text-left text-ctl text-ink focus-visible:outline-2 focus-visible:outline-focus phone:min-h-11"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((was) => !was)}
        data-testid="runs-weather-daily-toggle"
      >
        Daily figures
        <Chevron open={open} />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <table className="w-full table-fixed text-left text-row" data-testid="runs-weather-daily">
            <caption className="sr-only">Weather calls by day, newest first</caption>
            <thead>
              <tr>
                <th scope="col" className={HEAD}>Day (GMT) and what made it up</th>
                <th scope="col" className={`${HEAD} w-16 text-right`}>Calls</th>
              </tr>
            </thead>
            <tbody>
              {[...daily].reverse().map((day, i) => {
                const notes = dayNotes(day, { isToday: i === 0, dailyLimit });
                return (
                  <tr key={day.date} data-testid={`runs-weather-day-${day.date}`}>
                    <th scope="row" className={`${CELL} pr-2 font-normal text-ink`}>
                      {formatDay(day.date)}
                      {notes.length > 0 && <small className="ml-2 text-meta text-ink-2">{notes.join('; ')}</small>}
                      {day.total != null && <small className="block text-meta tabular-nums text-ink-3">{dayBreakdown(day)}</small>}
                    </th>
                    <td className={`${CELL} text-right tabular-nums`}>
                      {day.total == null ? <span className="text-ink-3">No count</span> : formatCalls(day.total)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

DailyFigures.propTypes = {
  daily: PropTypes.arrayOf(PropTypes.shape({ date: PropTypes.string.isRequired })).isRequired,
  dailyLimit: PropTypes.number.isRequired,
};

/**
 * Every job, its calls a day and its share, over the range's full days, in the server's order (most calls first).
 *
 * @param {object} props
 * @param {Array<{source: string, label: string, callsPerDay: ?number, share: ?number}>} props.jobs the served rows
 * @param {number} props.days the range
 */
export function JobTable({ jobs, days }) {
  const none = jobs.every((job) => job.callsPerDay == null);
  return (
    <section className="rounded-xl border border-line bg-surface p-4 phone:px-3" data-testid="runs-weather-jobs">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-ctl font-semibold text-ink">Calls by job</h3>
        <span className="text-meta text-ink-2">mean over the full days of the last {days} days</span>
      </div>
      {none ? (
        <p className="mt-3 text-row text-ink-2" data-testid="runs-weather-jobs-empty">
          No full day has been counted yet, so there is nothing to average.
        </p>
      ) : (
        <table className="mt-3 w-full text-left text-row">
          <caption className="sr-only">Weather calls by job</caption>
          <thead>
            <tr>
              <th scope="col" className={HEAD}>Job</th>
              <th scope="col" className={`${HEAD} text-right`}>Calls a day</th>
              <th scope="col" className={`${HEAD} pl-3 text-right`}>Share</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.source} data-testid={`runs-weather-job-${job.source}`}>
                <th scope="row" className={`${CELL} font-normal text-ink`}>{job.label}</th>
                <td className={`${CELL} text-right tabular-nums`}>{formatCalls(job.callsPerDay)}</td>
                <td className={`${CELL} pl-3 text-right tabular-nums text-ink-2`}>{formatShare(job.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

JobTable.propTypes = {
  jobs: PropTypes.arrayOf(PropTypes.shape({
    source: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    callsPerDay: PropTypes.number,
    share: PropTypes.number,
  })).isRequired,
  days: PropTypes.number.isRequired,
};
