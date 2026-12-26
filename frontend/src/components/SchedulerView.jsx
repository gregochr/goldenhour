import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { updateJobSchedule } from '../api/schedulerApi.js';
import DataSplitLayout from './data/DataSplitLayout.jsx';
import AllJobsTab from './scheduler/AllJobsTab.jsx';
import DayJobsTab from './scheduler/day/DayJobsTab.jsx';
import SchedulerTabs, { SCHEDULER_PANEL_ID, schedulerTabId } from './scheduler/SchedulerTabs.jsx';
import SchedulerJobPanel from './scheduler/SchedulerJobPanel.jsx';
import SchedulerHeading from './scheduler/SchedulerHeading.jsx';
import { ScheduleSwitchDialog } from './SolarScheduleControls.jsx';
import SubRegionToast from './subregions/SubRegionToast.jsx';
import useCloseWhenFilteredOut from '../hooks/useCloseWhenFilteredOut.js';
import useSchedulerActions from '../hooks/useSchedulerActions.js';
import useSchedulerData from '../hooks/useSchedulerData.js';
import useSchedulerFilters from '../hooks/useSchedulerFilters.js';
import useSchedulerTab from '../hooks/useSchedulerTab.js';
import useSchedulerToast from '../hooks/useSchedulerToast.js';
import useScheduleFailures from '../hooks/useScheduleFailures.js';
import useHashSelection from '../hooks/useHashSelection.js';
import usePanelEscape from '../hooks/usePanelEscape.js';
import { useVisiblePoll } from '../hooks/useVisiblePoll.js';
import { SCHEDULE_CRON, SCHEDULE_FIXED_DELAY, describeCron } from '../utils/schedulerView.js';

/** Polling interval for refreshing job statuses, the summary and the solar preview. */
const POLL_INTERVAL_MS = 30_000;

/** The Manage tab key; the hash adds the open job's key ({@code #manage/scheduler/near_term_batch_evaluation}). */
const TAB = 'scheduler';

/**
 * Reads the segments after {@code #manage/scheduler}: one job key ({@code [a-z0-9_]+}) opens that job's panel;
 * anything else (the bare tab) names none. The tab and date ride the query ({@code ?view=all}), not the path
 * (utils/schedulerQuery.js). Module-level so the hash hook's listener stays stable.
 */
function parseSchedulerHash(segments) {
  return segments.length === 1 && /^[a-z0-9_]+$/.test(segments[0]) ? segments[0] : null;
}

/** The path after the tab for a selection, the inverse of {@link parseSchedulerHash}. */
const formatSchedulerHash = (jobKey) => jobKey;

/** {@code keepQuery}: opening and closing a panel must keep {@code ?view=&date=}. */
const HASH_OPTIONS = { parse: parseSchedulerHash, format: formatSchedulerHash, keepQuery: true };

/** What a row click says when the job list never loaded, so no panel can open. */
const NO_JOB_DETAILS = "Couldn't load job details.";

/** An open job's key for the close-when-filtered check; module-level so the hook's dependencies stay stable. */
const jobId = (job) => job.jobKey;

/** The count beside All jobs: the served one, else the loaded list's, else none yet. */
function tabTotal(summary, loaded, jobs) {
  return summary?.total ?? (loaded ? jobs.length : null);
}

/**
 * Operations → Runs → Scheduler (scheduler-redesign-plan.md S4a): the header (title and a meta line from the served
 * summary), two tabs (Day's jobs, All jobs) and, over either, the job's panel as a 520px drawer
 * ({@code DataSplitLayout mode="overlay"}). A row opens that job's panel ({@code #manage/scheduler/{jobKey}}); the
 * tab and the Day's date ride the hash's query ({@code ?view=day|all&date=}), written with {@code replaceState}.
 *
 * <p>The server serves each job's status, next fire, catalogue entry, last fire and next fires, plus a summary
 * (counts and the soonest scheduled fire). The solar preview feeds the panel's Next fires and the list's "today" time.
 * All three are re-read every 30 seconds, and a poll tick is skipped while the Operations pane is hidden (the pane
 * stays mounted when the reader is on the Map or Plan tab). {@code useSchedulerData} holds them, and
 * {@code useSchedulerFilters} the All jobs search and chips. Every clock read in this view is the real clock (R-D7).
 */
export default function SchedulerView() {
  const rootRef = useRef(null);
  const {
    jobs, summary, loading, loaded, error, preview, previewFailed,
    loadJobs, loadPreview, reload, registerDayReload, refresh,
  } = useSchedulerData(rootRef);
  // The open editor, as { jobKey, n }: a new one, numbered, on each press of Edit, so a save knows the opening it came from.
  const [editingJob, setEditingJob] = useState(null);
  const openings = useRef(0);
  const { toast, say, showSaved, clearToast } = useSchedulerToast();
  const [switchingJob, setSwitchingJob] = useState(null);
  const {
    filters, search, setSearch, visibleJobs, filterKey, handleType, handleAll, handleStatus, handleFlag,
  } = useSchedulerFilters(jobs);
  const panelRef = useRef(null);

  const { selectedId: selectedKey, select, clear } = useHashSelection(TAB, HASH_OPTIONS);

  // Its hashchange listener is added after the selection's.
  const { view, changeView, dayWord, setDayWord } = useSchedulerTab();

  // Run now, Pause and Resume, held per job so a guard survives leaving the panel and coming back.
  const actions = useSchedulerActions(reload, selectedKey, say);

  const failures = useScheduleFailures();

  useVisiblePoll(refresh, POLL_INTERVAL_MS);

  const selectedJob = useMemo(
    () => (selectedKey == null ? null : jobs.find((job) => job.jobKey === selectedKey) ?? null),
    [jobs, selectedKey],
  );
  const panelOpen = selectedJob != null;
  // Read when a failed save answers, which may be long after the render that sent it.
  const panelShown = useRef(panelOpen);
  useEffect(() => {
    panelShown.current = panelOpen;
  }, [panelOpen]);

  // A hash naming no job (a pasted unknown key) leaves the bare tab address, replacing the entry. Only once the jobs
  // have loaded: a failed first load says nothing about what exists.
  useEffect(() => {
    if (loaded && selectedKey != null && selectedJob == null) clear({ replace: true });
  }, [loaded, selectedKey, selectedJob, clear]);

  // A different panel starts with no editor open (state adjusted while rendering, the pattern React documents for
  // state that follows a prop). An action failure is kept per job and cleared by that job's next action.
  const [panelKey, setPanelKey] = useState(selectedKey);
  if (panelKey !== selectedKey) {
    setPanelKey(selectedKey);
    setEditingJob(null);
  }

  const closePanel = useCallback((how) => clear(how), [clear]);
  // A row can be pressed before the job list arrives (the panel then opens when it does); if the list failed there is
  // nothing to open, and the reader is told rather than left with a dead row.
  const selectJob = useCallback((jobKey) => {
    if (!loaded && error != null) {
      say(NO_JOB_DETAILS);
      return;
    }
    select(jobKey);
  }, [select, loaded, error, say]);

  // A panel asked for before the list loaded, and the list then failed, can never open: leave the address clean.
  useEffect(() => {
    if (view === 'day' && !loaded && error != null && selectedKey != null) {
      clear({ replace: true });
      void (async () => say(NO_JOB_DETAILS))();
    }
  }, [view, loaded, error, selectedKey, clear, say]);
  useCloseWhenFilteredOut({
    selectedId: selectedKey,
    items: visibleJobs,
    getId: jobId,
    filterKey,
    onClose: closePanel,
  });

  const editing = selectedJob != null && editingJob?.jobKey === selectedJob.jobKey;
  const cancelEdit = useCallback(() => setEditingJob(null), []);
  // Esc steps back from the editor first, then closes the panel; with a save out it closes the panel.
  usePanelEscape({ active: panelOpen, panelRef, onEscape: editing ? cancelEdit : closePanel, onEscapeSaving: closePanel });

  // A save's answer closes only the editor it was sent from: another may have been opened while it was out.
  const closeSentEditor = (jobKey) => {
    setEditingJob((open) => (open === editingJob ? null : open));
    failures.succeeded(jobKey, editingJob.n);
  };

  // A failure that outlived its editor is kept with its job, and said in the toast too when no panel is open.
  const keepFailure = (job, message) => {
    const named = message.includes(job.displayName) ? message : `${job.displayName}: ${message}`;
    if (failures.keptAway(editingJob.token, named)) return;
    if (failures.report(job.jobKey, editingJob.n, message) && !panelShown.current) say(named);
  };

  const handleSolarSaved = async (job) => {
    closeSentEditor(job.jobKey);
    const [fresh] = await Promise.all([reload(), loadPreview()]);
    showSaved(fresh, job);
  };

  const handleSwitched = async () => {
    setSwitchingJob(null);
    await Promise.all([reload(), loadPreview()]);
  };

  // Rejects on failure, so the editor can say so beside its field. The cron editor adds the {@code timeZone} its UK
  // times were built in; the raw field and the fixed-delay presets send the value alone.
  const handleInlineSave = async (job, value, options = {}) => {
    // Only the two types that have an inline text edit may reach here; a solar or unrecognised job never sends a fixed
    // delay (a solar job has none, and 0 would be rejected or worse).
    let payload;
    if (job.scheduleType === SCHEDULE_CRON) {
      payload = { cronExpression: value, ...(options.timeZone ? { timeZone: options.timeZone } : {}) };
    } else if (job.scheduleType === SCHEDULE_FIXED_DELAY) {
      payload = { fixedDelayMs: Number(value) };
    } else {
      return;
    }
    await updateJobSchedule(job.jobKey, payload);
    closeSentEditor(job.jobKey);
    showSaved(await reload(), job);
  };

  const previewFor = (jobKey) => preview?.jobs?.find((p) => p.jobKey === jobKey) ?? null;
  const switchTarget = switchingJob ? jobs.find((j) => j.jobKey === switchingJob) : null;

  const openKey = selectedJob?.jobKey ?? null;

  const panel = selectedJob ? (
    <SchedulerJobPanel
      key={selectedJob.jobKey}
      job={selectedJob}
      jobs={jobs}
      preview={preview}
      previewFailed={previewFailed}
      editing={editing}
      actions={actions.stateOf(selectedJob.jobKey)}
      onClose={closePanel}
      onSelectJob={(jobKey) => select(jobKey)}
      onEditStart={() => {
        const token = failures.clear(selectedJob.jobKey);
        openings.current += 1;
        setEditingJob({
          jobKey: selectedJob.jobKey, n: openings.current, token,
        });
      }}
      saveFailure={failures.failureOf(selectedJob.jobKey)}
      onLateFailure={(message) => keepFailure(selectedJob, message)}
      onEditCancel={cancelEdit}
      onSolarSaved={() => handleSolarSaved(selectedJob)}
      onPartial={loadJobs}
      onInlineSave={handleInlineSave}
      onSwitch={() => {
        failures.openSwitch(selectedJob.jobKey);
        setSwitchingJob(selectedJob.jobKey);
      }}
      onRunNow={() => actions.runNow(selectedJob)}
      onPause={() => actions.pause(selectedJob)}
      onResume={() => actions.resume(selectedJob)}
    />
  ) : null;

  const list = (
    <div className="flex flex-col gap-4 p-4 max-[639px]:px-[14px] max-[639px]:py-3" data-testid="scheduler-list-pane">
      <SchedulerHeading jobs={jobs} summary={summary} loaded={loaded} />

      <SchedulerTabs
        view={view}
        onChange={changeView}
        total={tabTotal(summary, loaded, jobs)}
        dayWord={dayWord}
      />

      <div
        role="tabpanel"
        id={SCHEDULER_PANEL_ID}
        aria-labelledby={schedulerTabId(view)}
        tabIndex={view === 'day' ? 0 : undefined}
        className="min-w-0"
      >
        {view === 'all' ? (
          <AllJobsTab
            allJobs={jobs}
            jobs={visibleJobs}
            summary={summary}
            preview={preview}
            loading={loading}
            error={error}
            onRetry={reload}
            search={search}
            onSearch={setSearch}
            filters={filters}
            onType={handleType}
            onStatus={handleStatus}
            onFlag={handleFlag}
            onAll={handleAll}
            selectedKey={openKey}
            onSelect={(job) => select(job.jobKey)}
          />
        ) : (
          <DayJobsTab
            jobs={jobs}
            jobsError={error}
            onRetryJobs={reload}
            selectedKey={openKey}
            onSelect={selectJob}
            onDayWord={setDayWord}
            registerReload={registerDayReload}
          />
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible"
      data-testid="scheduler-view"
    >
      <DataSplitLayout
        mode="overlay"
        list={list}
        panel={panel}
        onClose={closePanel}
        panelLabel={selectedJob ? `${selectedJob.displayName} job` : 'Job'}
        backLabel="Scheduler"
        panelRef={panelRef}
        selectionKey={openKey}
        rowTestIdPrefix="scheduler"
        testId="scheduler-split"
      />

      <SubRegionToast message={toast.message} nonce={toast.nonce} onDone={clearToast} />

      {switchTarget && (
        <ScheduleSwitchDialog
          job={switchTarget}
          previewJob={previewFor(switchTarget.jobKey)}
          cronWords={describeCron(switchTarget.cronExpression)}
          onCancel={() => setSwitchingJob(null)}
          onSwitched={handleSwitched}
          onFailed={(message) => failures.switchFailed(`${switchTarget.displayName}: ${message}`)}
        />
      )}
    </div>
  );
}
