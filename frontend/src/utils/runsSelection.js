/**
 * What the Runs tab's panel address names, and what each selection shows: the path after {@code #manage/runs}
 * ({@code job/{id}}, {@code cycle/{id}}, {@code cycle/{id}/job/{jobRunId}}, {@code start}) read and written, and the
 * ids, labels and keys the view draws from a selection.
 */

const isId = (segment) => /^\d+$/.test(segment ?? '');

/**
 * Reads the segments after {@code #manage/runs}: {@code job/{id}} opens a job-run panel, {@code cycle/{id}} a cycle's,
 * {@code cycle/{id}/job/{jobRunId}} one of that cycle's batches, {@code start} the Start a run panel; anything else
 * (the bare tab) names no panel. Module-level so the hash hook's listener stays stable.
 *
 * @param {string[]} segments
 * @returns {object|null} the selection
 */
export function parseRunsHash(segments) {
  const [a, b, c, d] = segments;
  if (segments.length === 1 && a === 'start') return { type: 'start' };
  if (segments.length === 2 && a === 'job' && isId(b)) return { type: 'job', id: Number(b) };
  if (segments.length === 2 && a === 'cycle' && isId(b)) return { type: 'cycle', id: Number(b) };
  if (segments.length === 4 && a === 'cycle' && isId(b) && c === 'job' && isId(d)) {
    return { type: 'batch', cycleId: Number(b), id: Number(d) };
  }
  return null;
}

/**
 * The path after the tab for a selection, the inverse of {@link parseRunsHash}.
 *
 * @param {object} selection
 * @returns {string}
 */
export function formatRunsHash(selection) {
  switch (selection.type) {
    case 'start': return 'start';
    case 'cycle': return `cycle/${selection.id}`;
    case 'batch': return `cycle/${selection.cycleId}/job/${selection.id}`;
    default: return `job/${selection.id}`;
  }
}

/** Which panel a selection opens, and the run and cycle it reads. */
function selectionIds(selection) {
  const starting = selection?.type === 'start';
  const isBatch = selection?.type === 'batch';
  const isCycle = selection?.type === 'cycle';
  // A nested batch is a job-run panel too; its cycle stays read (shared, so going back is instant).
  const jobId = selection?.type === 'job' || isBatch ? selection.id : null;
  let cycleId = null;
  if (isCycle) cycleId = selection.id;
  else if (isBatch) cycleId = selection.cycleId;
  return {
    starting, isBatch, isCycle, jobId, cycleId, panelOpen: starting || jobId != null || isCycle,
  };
}

/** The panel's accessible name. */
function panelLabelOf({ starting, isCycle, jobId, cycleId }) {
  if (starting) return 'Start a run';
  if (isCycle) return `Cycle #${cycleId}`;
  if (jobId != null) return `Job run ${jobId}`;
  return 'Run';
}

/**
 * The shell's keys. A batch keeps its cycle's selection key, so closing everything returns focus to the cycle's row;
 * {@code focusKey} tells the shell that the body changed (cycle to batch and back) and the title takes focus again.
 * The selected Day row is the one whose panel is open (a batch marks its cycle's row).
 */
function keysOf({ starting, isBatch, jobId, cycleId }) {
  let rowKey = null;
  if (cycleId != null) rowKey = `cycle-${cycleId}`;
  else if (jobId != null) rowKey = `job-${jobId}`;
  let focusKey;
  if (!starting && cycleId != null) focusKey = isBatch ? `batch-${jobId}` : 'cycle';
  return { selectionKey: starting ? 'start' : rowKey, focusKey, selectedRowKey: rowKey };
}

/**
 * Everything the Runs view draws from a selection.
 *
 * @param {object|null} selection from {@link parseRunsHash}
 * @returns {{starting: boolean, isBatch: boolean, isCycle: boolean, jobId: number|null, cycleId: number|null,
 *   panelOpen: boolean, panelLabel: string, backLabel: string, selectionKey: string|null, focusKey: string|undefined,
 *   selectedRowKey: string|null}}
 */
export function selectionView(selection) {
  const ids = selectionIds(selection);
  return {
    ...ids,
    ...keysOf(ids),
    panelLabel: panelLabelOf(ids),
    // On a phone the layout's back bar is the only back row: from a batch it names the cycle.
    backLabel: ids.isBatch ? `Cycle #${ids.cycleId}` : 'Runs',
  };
}
