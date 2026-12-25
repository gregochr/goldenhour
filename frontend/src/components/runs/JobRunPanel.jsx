import { useState } from 'react';
import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import PanelSection from '../data/PanelSection.jsx';
import KvList from '../data/KvList.jsx';
import StatusDot from '../data/StatusDot.jsx';
import DispositionBreakdown from '../DispositionBreakdown.jsx';
import { CallsSection, DiagnosticsSection, EvaluationsSection } from './JobRunSections.jsx';
import PanelStateText from './PanelStateText.jsx';
import useJobRunCalls from '../../hooks/useJobRunCalls.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { evaluationRows, scopeItems } from '../../utils/jobRunPanel.js';
import { batchStatusView, noteToneClass, runStatusView } from '../../utils/runStatus.js';
import { anthropicBatchId, formatClockUk, groupLabel, midTruncate } from '../../utils/runsView.js';

/** A batch id sets in mono 18px (not the serif title) so it reads as an id. */
const BATCH_TITLE_CLASS = 'break-all tabular-nums text-[18px] font-semibold leading-tight text-ink';

/** The meta line: "{group} · job run #{id} · {status} · {HH:MM} → {HH:MM}". */
function metaLine(detail) {
  const { run } = detail;
  const start = formatClockUk(run.startedAt);
  const end = formatClockUk(run.completedAt);
  const span = start && end ? `${start} → ${end}` : start;
  return [groupLabel(detail.group), `job run #${run.id}`, runStatusView(detail.status).label, span]
    .filter(Boolean).join(' · ');
}

/** "‹ Cycle #412" above the title, for a batch opened from its cycle. A phone carries it in its own back bar. */
function BackRow({ label, onBack, isMobile }) {
  if (!onBack || !label || isMobile) return null;
  return (
    <button
      type="button"
      className="flex min-h-11 shrink-0 items-center gap-1 border-b border-line px-[18px] text-left text-ctl font-medium text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
      onClick={onBack}
      data-testid="job-run-back"
    >
      <span aria-hidden="true">&lsaquo;</span>
      {label}
    </button>
  );
}

BackRow.propTypes = { label: PropTypes.string, onBack: PropTypes.func, isMobile: PropTypes.bool.isRequired };

/** The Scope section's rows: {@code scopeItems}, with the batch status as a dot and the strategies as tags. */
function scopeRows(detail) {
  const { items, strategies } = scopeItems(detail);
  const rows = items.map(statusCell);
  if (strategies.length > 0) {
    rows.push({ label: 'Strategies', testId: 'job-run-strategies', value: <StrategyTags strategies={strategies} /> });
  }
  return rows;
}

/** A batch-status row reads as a dot with its words; every other row is as served. */
function statusCell(item) {
  if (!item.batchStatus) return item;
  const view = batchStatusView(item.value);
  return { ...item, value: <StatusDot tone={view.tone} halo={view.halo}>{view.label}</StatusDot> };
}

/** The strategy names of a run as tags, a JFDI one in amber. */
function StrategyTags({ strategies }) {
  return (
    <span className="flex flex-wrap gap-1">
      {strategies.map((tag) => (
        <span
          key={tag.name}
          className={`rounded-sm border px-1.5 py-px tabular-nums text-meta ${
            tag.jfdi ? 'border-caution/60 text-caution' : 'border-edge text-ink-2'
          }`}
          data-testid={`job-run-strategy-${tag.name}`}
        >
          {tag.label}
        </span>
      ))}
    </span>
  );
}

StrategyTags.propTypes = { strategies: PropTypes.arrayOf(PropTypes.object).isRequired };

/** The panel title and its look: a batch's id, mid-truncated, else the run's name, type or "Job run". */
function panelTitle(detail) {
  const batchId = anthropicBatchId(detail);
  if (batchId != null) return { title: midTruncate(batchId), titleClassName: BATCH_TITLE_CLASS };
  return { title: detail.name || detail.run.runType || 'Job run', titleClassName: undefined };
}

/** Where the live progress is: under this line when the layout puts it here, else on the Runs list. */
function ProgressNote({ progress }) {
  return (
    <PanelSection label="Progress" testId="job-run-progress-note">
      <p className="text-ctl text-ink-2">
        {progress ? 'Following this run live below.' : 'Following this run live in the progress panel on the Runs list.'}
      </p>
      {progress && <div className="mt-3">{progress}</div>}
    </PanelSection>
  );
}

ProgressNote.propTypes = { progress: PropTypes.node };

/** The served note under the title, tinted by its tone, beside the run's status. */
function NoteBox({ note, tone, status }) {
  return (
    <div className="border-b border-line px-[18px] py-3 max-[639px]:px-4" data-testid="job-run-note">
      <p className={`flex items-center gap-2 text-ctl ${noteToneClass(tone)}`}>
        <StatusDot tone={status.tone} halo={status.halo}>{status.label}</StatusDot>
        <span className="min-w-0 break-words [overflow-wrap:anywhere]">{note}</span>
      </p>
    </div>
  );
}

NoteBox.propTypes = { note: PropTypes.string.isRequired, tone: PropTypes.string, status: PropTypes.object.isRequired };

/** The run's calls. They reload quietly when the run's own figures move (a running run finishing, a batch landing). */
function useScopedCalls(detail) {
  const run = detail?.run ?? null;
  const reloadKey = run ? `${detail.status}|${run.completedAt}|${run.succeeded}|${run.failed}` : '';
  const calls = useJobRunCalls(run?.id ?? null, run?.runType ?? null, reloadKey);
  return { run, calls };
}

/** Whether every section is empty once the calls have settled and no live panel is following the run. */
function hasNothingToShow({ calls, rows, dispositionCount, isActiveRun }) {
  return !calls.loading && !calls.error && rows.length === 0 && calls.apiCalls.length === 0
    && calls.batchSummary == null && dispositionCount === 0 && !isActiveRun;
}

/**
 * The job-run panel (plan §5.2): everything the old job-run row's expansion and the grid row showed, in sections that
 * appear only when they have data: Scope, Dispositions, Evaluations, Calls and Diagnostics. The same panel opens for
 * a standalone job run and for a cycle's batch (loaded by id, so a deep link works).
 *
 * <p>While this run is the one {@code RunProgressPanel} follows, the panel shows a "Progress" note pointing at that
 * panel instead of opening a second subscription.
 *
 * @param {object} props
 * @param {object|null} props.detail the job-run detail ({@code run}, {@code status}, {@code group}, {@code name},
 *   {@code note}, {@code noteTone}, {@code triggeredManually}, {@code batch}), or null while it loads
 * @param {boolean} props.loading true until the detail arrives
 * @param {string|null} props.error why the detail could not load
 * @param {boolean} props.notFound true when the server has no such job run
 * @param {boolean} props.isActiveRun true when the live progress panel is following this run
 * @param {import('react').ReactNode} [props.progress] the live progress panel, when the layout puts it here (below
 *   1000px, the list is covered by this panel); the same one mount that otherwise sits above the list
 * @param {() => void} props.onClose closes the panel
 * @param {string} [props.backLabel] a batch opened from its cycle: the cycle's name ("Cycle #412") for the "‹" row
 * @param {() => void} [props.onBack] returns to that cycle; with {@code backLabel} draws the row above the title on
 *   split and overlay (on a phone the layout's own back bar carries the same label, so no second back row is drawn)
 */
export default function JobRunPanel({
  detail = null, loading, error = null, notFound = false, isActiveRun = false, onClose, backLabel, onBack,
  progress = null,
}) {
  const isMobile = useIsMobile();
  const backRow = <BackRow label={backLabel} onBack={onBack} isMobile={isMobile} />;
  const { run, calls } = useScopedCalls(detail);
  const [dispositions, setDispositions] = useState({ id: null, count: null });

  if (!detail) {
    return (
      <>
      {backRow}
      <PanelShell title="Job run" onClose={onClose} testIdPrefix="job-run-panel">
        <PanelStateText
          testId="job-run-panel-state"
          loading={loading}
          error={error}
          notFound={notFound}
          goneText="This job run no longer exists."
        />
      </PanelShell>
      </>
    );
  }

  const status = runStatusView(detail.status);
  const { title, titleClassName } = panelTitle(detail);
  const rows = scopeRows(detail);

  const dispositionCount = dispositions.id === run.id ? dispositions.count : null;
  const nothingToShow = hasNothingToShow({ calls, rows, dispositionCount, isActiveRun });

  return (
    <>
    {backRow}
    <PanelShell
      title={title}
      titleClassName={titleClassName}
      subtitle={<span data-testid="job-run-meta">{metaLine(detail)}</span>}
      onClose={onClose}
      testIdPrefix="job-run-panel"
      testId="job-run-panel"
    >
      {isActiveRun && <ProgressNote progress={progress} />}

      {detail.note && <NoteBox note={detail.note} tone={detail.noteTone} status={status} />}

      {(rows.length > 0) && (
        <PanelSection label="Scope" testId="job-run-scope">
          <KvList items={rows} />
        </PanelSection>
      )}

      <DispositionBreakdown
        key={run.id}
        jobRunId={run.id}
        onLoaded={(count) => setDispositions({ id: run.id, count })}
      />

      <EvaluationsSection rows={evaluationRows(calls.apiCalls)} />

      <CallsSection
        apiCalls={calls.apiCalls}
        batchSummary={calls.batchSummary}
        rate={run.exchangeRateGbpPerUsd ?? null}
        loading={calls.loading}
        error={calls.error}
      />

      <DiagnosticsSection apiCalls={calls.apiCalls} />

      {nothingToShow && (
        <p className="px-[18px] py-4 text-sm text-ink-3" data-testid="job-run-no-detail">
          No detail available
        </p>
      )}
    </PanelShell>
    </>
  );
}

JobRunPanel.propTypes = {
  detail: PropTypes.shape({
    run: PropTypes.shape({
      id: PropTypes.number.isRequired,
      runType: PropTypes.string,
      exchangeRateGbpPerUsd: PropTypes.number,
    }).isRequired,
    status: PropTypes.string,
    group: PropTypes.string,
    name: PropTypes.string,
    note: PropTypes.string,
    noteTone: PropTypes.string,
    triggeredManually: PropTypes.bool,
    batch: PropTypes.object,
  }),
  loading: PropTypes.bool.isRequired,
  error: PropTypes.string,
  notFound: PropTypes.bool,
  isActiveRun: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  backLabel: PropTypes.string,
  onBack: PropTypes.func,
  progress: PropTypes.node,
};
