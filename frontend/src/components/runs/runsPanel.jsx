import CyclePanel from './CyclePanel.jsx';
import JobRunPanel from './JobRunPanel.jsx';
import StartRunPanel from './StartRunPanel.jsx';
import { selectionView } from '../../utils/runsSelection.js';

/**
 * The open panel for a selection, or null. A function rather than a component: the list-and-panel shell reads a falsy
 * value as "no panel", which an element that draws nothing would not be.
 *
 * @param {object} args
 * @param {object|null} args.selection the panel's selection
 * @param {object} args.job the open job run ({@code useJobRunDetail})
 * @param {object} args.cycle the open cycle ({@code useCycleDetail})
 * @param {(id: number) => object|null} args.cycleRow the cycle's Day row, when on screen
 * @param {{activeRunId: number|null, progress: import('react').ReactNode, progressInPanel: boolean}} args.run the
 *   followed run and its live panel
 * @param {{onRunStarted: Function, onFinished: Function, onHeldSaid: Function, runState: object}} args.start the Start a run panel's props
 * @param {{onClose: Function, onBackToCycle: Function, onOpenBatch: Function}} args.actions
 * @returns {import('react').ReactElement|null}
 */
export default function runsPanel({ selection, job, cycle, cycleRow, run, start, actions }) {
  const { starting, isBatch, isCycle, jobId, cycleId } = selectionView(selection);
  if (starting) {
    return (
      <StartRunPanel
        onRunStarted={start.onRunStarted}
        onFinished={start.onFinished}
        onHeldSaid={start.onHeldSaid}
        onClose={actions.onClose}
        runState={start.runState}
      />
    );
  }
  if (isCycle) {
    return (
      <CyclePanel
        key={`cycle-${cycleId}`}
        id={cycleId}
        detail={cycle.detail}
        item={cycleRow(cycleId)}
        loading={cycle.loading}
        error={cycle.error}
        notFound={cycle.notFound}
        fetchedAt={cycle.fetchedAt}
        onRefresh={cycle.refresh}
        onClose={actions.onClose}
        onOpenBatch={actions.onOpenBatch}
      />
    );
  }
  if (jobId == null) return null;
  return (
    <JobRunPanel
      key={jobId}
      detail={job.detail}
      loading={job.loading}
      error={job.error}
      notFound={job.notFound}
      isActiveRun={jobId === run.activeRunId}
      onClose={actions.onClose}
      backLabel={isBatch ? `Cycle #${cycleId}` : undefined}
      onBack={isBatch ? actions.onBackToCycle : undefined}
      progress={run.progressInPanel ? run.progress : null}
    />
  );
}
