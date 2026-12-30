/**
 * What the Runs list column says about the view on screen, and where the live progress panel sits.
 */
import { ukDateStr } from './mapDates.js';
import { dayTabWord } from './runsDay.js';

/**
 * The header's and tabs' facts.
 *
 * @param {object} query the address's query
 * @param {{day: object, cost: object, timing: object, weather: object}} views the served views
 * @param {string|null} liveError the live head's load error
 * @returns {{updatedAt: (Date|null|undefined), refreshes: boolean, dayWord: string, error: string|null}}
 */
export function runsListFacts(query, {
  day, cost, timing, weather,
}, liveError) {
  const today = day.data?.isToday ? day.data.date : ukDateStr(new Date());
  const shownDay = day.data?.date ?? query.date ?? today;
  const onDay = query.view === 'day';
  return {
    // "Updated" follows the view on screen: a view still loading shows none (never the last one's).
    updatedAt: {
      day: day.updatedAt, cost: cost.updatedAt, timing: timing.updatedAt, weather: weather.updatedAt,
    }[query.view],
    refreshes: onDay && day.data?.isToday !== false,
    dayWord: dayTabWord(shownDay, today),
    // The Day view draws its own load error, so the live head's is not said beside it.
    error: day.error && onDay ? null : liveError,
  };
}

/**
 * Below 1000px the open job-run panel covers the list, so the run it names carries its own live progress inside it.
 * Moved, never duplicated: one mount, hence one subscription, wherever it sits. A panel that has failed to load, or
 * that names no run the server has, shows no progress, so it stays on the list.
 *
 * @param {object} args
 * @param {boolean} args.isSplit whether the list and panel sit side by side
 * @param {number|null} args.jobId the open job run
 * @param {number|null} args.activeRunId the followed run
 * @param {{error: string|null, notFound: boolean}} args.job the open job run's state
 * @returns {boolean}
 */
export function progressSitsInPanel({ isSplit, jobId, activeRunId, job }) {
  return !isSplit && jobId != null && jobId === activeRunId && !job.error && !job.notFound;
}
