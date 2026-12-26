import { useMemo } from 'react';
import { buildRows, needsALook, summaryCounts } from '../utils/schedulerDay.js';
import { buildLinks, buildRepeatingRows } from '../utils/schedulerDayOverlays.js';

/**
 * What the Day's jobs tab draws, from the served day and the jobs list: the scheduled and repeating rows, the declared
 * links between them, "Needs a look" and the outcome counts, each memoised.
 *
 * @param {object|null} data the served day, or null until it has arrived
 * @param {Array<object>} jobs the served jobs list
 * @returns {{jobsByKey: object, rows: Array<object>, repeatingRows: Array<object>, links: Array<object>,
 *   look: object, counts: object}}
 */
export default function useDayJobsModel(data, jobs) {
  const jobsByKey = useMemo(() => Object.fromEntries(jobs.map((job) => [job.jobKey, job])), [jobs]);
  const rows = useMemo(() => buildRows(data, jobs), [data, jobs]);
  const repeatingRows = useMemo(() => buildRepeatingRows(data, jobs), [data, jobs]);
  const links = useMemo(
    () => buildLinks(jobs, [...rows, ...repeatingRows].map((row) => row.jobKey)),
    [jobs, rows, repeatingRows],
  );
  const look = useMemo(() => needsALook(data), [data]);
  const counts = useMemo(() => summaryCounts(data), [data]);
  return { jobsByKey, rows, repeatingRows, links, look, counts };
}
