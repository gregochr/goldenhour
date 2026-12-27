/**
 * Pure view helpers for the live run-progress panel: the rows grouped by place, and the header, bar and count
 * figures a run summary gives.
 */

/** Sorts by place, then date, then event. */
const byPlaceDateEvent = (a, b) => (
  a.locationName.localeCompare(b.locationName)
  || a.targetDate.localeCompare(b.targetDate)
  || a.targetType.localeCompare(b.targetType)
);

/**
 * The task rows grouped by place, places and rows both in order.
 *
 * @param {object} tasks task snapshots keyed by task key
 * @returns {Object<string, Array<object>>} rows by location name
 */
export function groupTasks(tasks) {
  const byLocation = {};
  for (const task of Object.values(tasks).sort(byPlaceDateEvent)) {
    if (!byLocation[task.locationName]) byLocation[task.locationName] = [];
    byLocation[task.locationName].push(task);
  }
  return byLocation;
}

/** A summary's counter, 0 when the summary has none. */
const counter = (summary, key) => summary?.[key] || 0;

/** A counter's share of the total, in percent; 0 while there is no total. */
const share = (count, total) => (total > 0 ? (count / total) * 100 : 0);

/** Milliseconds as seconds to one decimal. */
const seconds = (ms) => (ms / 1000).toFixed(1);

/**
 * What the panel draws from a run summary (or none yet).
 *
 * @param {object|null} summary the latest run summary or completion payload
 * @returns {{total: number, completed: number, failed: number, skipped: number, triaged: number,
 *   inProgress: number, pending: number, phase: string|null, pctComplete: number, pctFailed: number,
 *   pctSkipped: number, pctTriaged: number, pctInProgress: number, elapsedSec: string, durationSec: string|null}}
 */
export function progressFigures(summary) {
  const total = counter(summary, 'total');
  const completed = counter(summary, 'completed');
  const failed = counter(summary, 'failed');
  const skipped = counter(summary, 'skipped');
  const triaged = counter(summary, 'triaged');
  const inProgress = counter(summary, 'inProgress');
  return {
    total,
    completed,
    failed,
    skipped,
    triaged,
    inProgress,
    pending: total - completed - failed - skipped - triaged - inProgress,
    phase: summary?.phase || null,
    pctComplete: share(completed, total),
    pctFailed: share(failed, total),
    pctSkipped: share(skipped, total),
    pctTriaged: share(triaged, total),
    pctInProgress: share(inProgress, total),
    elapsedSec: summary?.elapsedMs ? seconds(summary.elapsedMs) : '0.0',
    durationSec: summary?.durationMs ? seconds(summary.durationMs) : null,
  };
}
