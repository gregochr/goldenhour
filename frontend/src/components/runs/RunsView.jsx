import { useCallback, useEffect, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import DataSplitLayout from '../data/DataSplitLayout.jsx';
import RunProgressPanel from '../RunProgressPanel';
import RunsHeader from './RunsHeader.jsx';
import RunsTopStack from './RunsTopStack.jsx';
import RunsViewBody from './RunsViewBody.jsx';
import RunsViewTabs, { PANEL_ID, tabId } from './RunsViewTabs.jsx';
import runsLiveStripFor from './runsLiveStripFor.jsx';
import runsPanel from './runsPanel.jsx';
import { useIsSplitLayout } from '../../hooks/useIsSplitLayout.js';
import { useStartRunState } from './StartRunPanel.jsx';
import SubRegionToast from '../subregions/SubRegionToast.jsx';
import useHashSelection from '../../hooks/useHashSelection.js';
import useCycleDetail from '../../hooks/useCycleDetail.js';
import useJobRunDetail from '../../hooks/useJobRunDetail.js';
import useMovable from '../../hooks/useMovable.jsx';
import usePanelEscape from '../../hooks/usePanelEscape.js';
import useRunsAddress from '../../hooks/useRunsAddress.js';
import { useBatchRowFocus, useDismissedRunFocus, useStartButtonFocus } from '../../hooks/useRunsFocus.js';
import useRunsLive from '../../hooks/useRunsLive.js';
import useRunsStartOutcome from '../../hooks/useRunsStartOutcome.js';
import useRunsViews from '../../hooks/useRunsViews.js';
import { formatRunsHash, parseRunsHash, selectionView } from '../../utils/runsSelection.js';
import { progressSitsInPanel, runsListFacts } from '../../utils/runsViewFacts.js';
import { textButtonClass } from '../users/userFormClasses.js';

/** The Manage tab key; the hash adds {@code job/{id}}, {@code cycle/{id}[/job/{id}]} or {@code start}. */
const TAB = 'runs';

/**
 * Operations → Runs (runs-deep-dive-plan.md D2): the Runs header, the progress panel and the running-cycle banner, the
 * view tabs (Day, Cost trends, Timing) and the view, on the shared Data list-and-panel shell. The server serves
 * every row, status, figure and count (R-D1); this view asks and renders.
 *
 * <p>The view, the Day's date and its filter chip ride the hash query ({@code ?view=day&date=2026-11-01&filter=cycles},
 * {@code utils/runsQuery.js}); the path ({@code job/{id}}, {@code cycle/{id}[/job/{id}]}, {@code start}) is the
 * panel's. A Day row opens its detail panel through its "Open run detail" link: a cycle opens the cycle panel, whose
 * batch rows open the job-run panel nested under it. While the server names a running cycle a live banner sits above
 * the view tabs, on every view; it and the open cycle panel share one fetch ({@code useCycleDetail}). Start a run
 * opens {@code #manage/runs/start}. A start with a job run id opens that run's panel; one without closes the Start
 * panel and toasts the server's line.
 *
 * <p>The run {@code RunProgressPanel} follows ({@code activeRunId}, kept in ManageView so it survives leaving the tab)
 * draws above the views rather than inside the Start panel, so closing that panel never drops it. Every clock read in
 * this view is the real clock (R-D7): Operations never follows an admin's Rewind.
 *
 * @param {object} props
 * @param {number|null} [props.activeRunId] the run whose progress is followed, kept by ManageView
 * @param {(jobRunId: number) => void} props.onActiveRunChange sets that run
 * @param {() => void} props.onActiveRunClear clears it
 * @param {(runningCount: number) => void} [props.onLiveCountChange] told the server's {@code runningCount} on each of
 *   this view's own refreshes, for the live count beside Runs in ManageView's navigation
 */
export default function RunsView({
  activeRunId = null, onActiveRunChange, onActiveRunClear, onLiveCountChange = undefined,
}) {
  const isSplit = useIsSplitLayout();
  const rootRef = useRef(null);
  // The Operations pane stays mounted, hidden, while the reader is on the Map or Plan tab: no polling then.
  const isPaused = useCallback(() => rootRef.current?.closest('[hidden]') != null, []);
  const runsLive = useRunsLive({ isPaused });
  const address = useRunsAddress();
  const { query, handleViewChange } = address;
  const views = useRunsViews({ address, runsLive, isPaused });
  const { day, refreshAll } = views;
  // The Start a run panel's in-flight flags and message live here, so closing it mid-request keeps both.
  const startState = useStartRunState();
  const hashOptions = useMemo(() => ({ parse: parseRunsHash, format: formatRunsHash, keepQuery: true }), []);
  const { selectedId: selection, select, clear } = useHashSelection(TAB, hashOptions);
  const panelRef = useRef(null);

  const view = selectionView(selection);
  const { starting, isBatch, isCycle, jobId, cycleId, panelOpen } = view;
  const job = useJobRunDetail(jobId, runsLive.pollCount);
  const cycle = useCycleDetail(cycleId, { isPaused });
  const liveId = runsLive.meta?.liveCycleId ?? null;
  const live = useCycleDetail(liveId, { isPaused });

  // Every refresh of the live head carries the server's running count, which ManageView shows beside Runs.
  useEffect(() => {
    if (runsLive.meta) onLiveCountChange?.(runsLive.meta.runningCount ?? 0);
    // Only a refresh reports: the callback's identity must not re-report.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runsLive.pollCount]);

  // A hash naming no job run or cycle (a pasted unknown id) leaves the bare tab address, replacing the entry.
  const notFound = job.notFound || (isCycle && cycle.notFound);
  useEffect(() => {
    if (!notFound) return;
    // A batch the server has no run for returns to its cycle, not to the bare tab.
    if (isBatch && !cycle.notFound) select({ type: 'cycle', id: cycleId }, { replace: true });
    else clear({ replace: true });
  }, [notFound, isBatch, cycleId, cycle.notFound, select, clear]);

  // The cycle's served name, when the Day on screen holds its row; the banner and panel fall back to the cycle type's.
  const cycleRow = (id) => day.data?.runs.find((row) => row.id === `cycle-${id}`) ?? null;

  const { headingRef, handleDismissRun } = useDismissedRunFocus(activeRunId, onActiveRunClear, panelRef);

  const closePanel = useCallback((how) => clear(how), [clear]);

  // F7: nothing closes an open panel but the reader. A date change or a Day chip never does (it was opened
  // deliberately, and it is read by its own id, not from the day on screen).

  // Back, Esc and the back control return a batch to its cycle; the x closes everything.
  const backToCycle = useCallback(() => {
    if (cycleId != null) select({ type: 'cycle', id: cycleId });
  }, [cycleId, select]);
  usePanelEscape({ active: panelOpen, panelRef, onEscape: isBatch ? backToCycle : closePanel });

  useBatchRowFocus({ selection, isCycle, cycleDetail: cycle.detail, panelRef });
  const {
    handleRunStarted, handleStartFinished, toast, clearToast, hushToast,
  } = useRunsStartOutcome({
    starting, onActiveRunChange, refreshAll, select, closePanel, rootRef,
  });
  const startButtonRef = useStartButtonFocus(starting);

  // A Day row's "Open run detail": a cycle opens the cycle panel, a job run its job-run panel.
  function openDetail(row) {
    if (row.kind === 'CYCLE') select({ type: 'cycle', id: row.cycleId });
    else select({ type: 'job', id: row.jobRunId });
  }

  // Mounted once, below, and moved between the list and the job-run panel: remounting it re-opened the live stream.
  const progress = useMovable(activeRunId ? (
    <RunProgressPanel
      // key: starting another run while a finished one is kept must replace the panel, not hand a new run id to a
      // panel still holding the old run's tasks, summary and failure line.
      key={activeRunId}
      jobRunId={activeRunId}
      onComplete={refreshAll}
      onAutoClear={onActiveRunClear}
      onDismiss={handleDismissRun}
    />
  ) : null);
  // Not while the panel is failed (it shows no progress then).
  const progressInPanel = progressSitsInPanel({ isSplit, jobId, activeRunId, job });

  const panel = runsPanel({
    selection,
    job,
    cycle,
    cycleRow,
    run: { activeRunId, progress: progress.slot, progressInPanel },
    start: {
      onRunStarted: handleRunStarted, onFinished: handleStartFinished, onHeldSaid: hushToast, runState: startState,
    },
    actions: {
      onClose: closePanel,
      onBackToCycle: backToCycle,
      onOpenBatch: (jobRunId) => select({ type: 'batch', cycleId, id: jobRunId }),
    },
  });

  const liveStrip = runsLiveStripFor({
    liveId, live, cycleRow, onOpen: () => select({ type: 'cycle', id: liveId }),
  });

  // On a phone the layout's back bar carries Refresh for a cycle (frame 12).
  const backAction = isCycle ? (
    <button type="button" className={`${textButtonClass} min-h-11 px-3`} onClick={cycle.refresh} data-testid="cycle-back-refresh">
      Refresh
    </button>
  ) : null;

  // What sits in the list column: the header, the stack above the views (progress, error, the live banner: on every
  // view), the view tabs, and the view itself.
  const facts = runsListFacts(query, views, runsLive.error);

  return (
    <div
      ref={rootRef}
      className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible"
      data-testid="runs-view"
    >
      <DataSplitLayout
        list={(
          <div className="@container flex flex-col gap-4 p-4 max-[639px]:px-[14px] max-[639px]:py-3" data-testid="runs-list-pane">
            <RunsHeader
              headingRef={headingRef}
              startButtonRef={startButtonRef}
              updatedAt={facts.updatedAt}
              refreshes={facts.refreshes}
              onRefresh={refreshAll}
              onStart={() => select({ type: 'start' })}
            />
            <RunsTopStack
              progress={progressInPanel ? null : progress.slot}
              error={facts.error}
              liveStrip={liveStrip}
            />
            <RunsViewTabs view={query.view} onChange={handleViewChange} dayWord={facts.dayWord} />
            <div id={PANEL_ID} role="tabpanel" aria-labelledby={tabId(query.view)} className="flex flex-col gap-4">
              <RunsViewBody
                address={address}
                views={views}
                selectedKey={view.selectedRowKey}
                panelOpen={panelOpen}
                onOpenDetail={openDetail}
              />
            </div>
          </div>
        )}
        panel={panel}
        onClose={closePanel}
        panelLabel={view.panelLabel}
        backLabel={view.backLabel}
        onBack={isBatch ? backToCycle : undefined}
        backAction={backAction}
        panelRef={panelRef}
        selectionKey={view.selectionKey}
        focusKey={view.focusKey}
        rowTestIdPrefix="runs"
        testId="runs-split"
      />
      {progress.mount}
      <SubRegionToast message={toast?.text ?? null} nonce={toast?.count} onDone={clearToast} />
    </div>
  );
}

RunsView.propTypes = {
  activeRunId: PropTypes.number,
  onActiveRunChange: PropTypes.func.isRequired,
  onActiveRunClear: PropTypes.func.isRequired,
  onLiveCountChange: PropTypes.func,
};
