import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import KvList from '../data/KvList.jsx';
import CycleBatches from './CycleBatches.jsx';
import CyclePhases from './CyclePhases.jsx';
import PanelStateText from './PanelStateText.jsx';
import { formatRelativeTimeUk, formatTimestampUk } from '../../utils/conversions.js';
import { cycleMetaLine, cycleName, waitingBatches } from '../../utils/cycleView.js';
import { cycleStatusView } from '../../utils/runStatus.js';
import { formatClockUk, formatSpendUsd, midTruncate, runCostText } from '../../utils/runsView.js';
import { textButtonClass } from '../users/userFormClasses.js';

/** "msgbatch_01JBX…3F and msgbatch_01JBX…2D, submitted 15:03. Checked just now." */
function waitingDetail(waiting, submittedAt, fetchedAt) {
  const ids = waiting.map((b) => midTruncate(b.anthropicBatchId));
  const joined = ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : ids[0];
  const clock = formatClockUk(submittedAt);
  const checked = fetchedAt ? formatRelativeTimeUk(new Date(fetchedAt).toISOString()) : '';
  return [
    joined ? `${joined}${clock ? `, submitted ${clock}` : ''}.` : null,
    checked ? `Checked ${checked}.` : null,
  ].filter(Boolean).join(' ');
}

/** The tide-tinted box for a running cycle: what it is waiting on. */
function WaitingBox({ detail, fetchedAt }) {
  const { run } = detail;
  const { waiting, total, submittedAt } = waitingBatches(detail);
  if (run.status !== 'RUNNING' || !run.waitingOn) return null;
  const heading = waiting.length > 0 ? `Waiting on ${waiting.length} of ${total} batches` : run.waitingOn;
  return (
    <div className="border-b border-line px-[18px] py-3 max-[639px]:px-4">
      <div className="rounded-lg border border-tide/40 bg-tide/10 px-3 py-2.5" data-testid="pipeline-run-detail-waiting">
        <p className="break-words text-ctl font-semibold text-ink">{heading}</p>
        {waiting.length > 0 && (
          <p className="mt-0.5 break-words text-row text-ink-2 [overflow-wrap:anywhere]">
            {waitingDetail(waiting, submittedAt, fetchedAt)}
          </p>
        )}
      </div>
    </div>
  );
}

WaitingBox.propTypes = { detail: PropTypes.object.isRequired, fetchedAt: PropTypes.number };

/** The amber (degraded) or coral (failed) box with the server's failure reason. */
function FailureBox({ run }) {
  if (!run.failureReason || (run.status !== 'DEGRADED' && run.status !== 'FAILED')) return null;
  const failed = run.status === 'FAILED';
  return (
    <div className="border-b border-line px-[18px] py-3 max-[639px]:px-4">
      <div
        className={`rounded-lg border px-3 py-2.5 ${failed ? 'border-danger/50 bg-danger/10' : 'border-caution/50 bg-caution/10'}`}
        data-testid={failed ? 'pipeline-run-detail-failure' : 'pipeline-run-detail-degraded'}
      >
        <p className={`text-meta font-semibold ${failed ? 'text-danger' : 'text-caution'}`}>
          {failed ? 'Failed' : 'Degraded'}
        </p>
        <p className="mt-0.5 break-words text-ctl text-ink [overflow-wrap:anywhere]">{run.failureReason}</p>
      </div>
    </div>
  );
}

FailureBox.propTypes = { run: PropTypes.object.isRequired };

/** Refresh as a text button beside the x; on a phone the layout's back bar carries it instead. */
function RefreshAction({ onRefresh }) {
  return (
    <button
      type="button"
      className={`${textButtonClass} max-[639px]:hidden`}
      onClick={onRefresh}
      data-testid="cycle-panel-refresh"
    >
      Refresh
    </button>
  );
}

RefreshAction.propTypes = { onRefresh: PropTypes.func.isRequired };

/** The footer's rows: the batch cost (so far, while running) and when the cycle completed. */
function cycleFooterItems(detail) {
  const { run } = detail;
  const usd = formatSpendUsd(detail.costMicroDollars);
  const cost = runCostText({ costMicroDollars: detail.costMicroDollars, costGbpRate: detail.costGbpRate });
  return [
    {
      label: run.status === 'RUNNING' ? 'Batch cost so far' : 'Batch cost',
      testId: 'cycle-cost',
      value: (
        <span className="tabular-nums">
          {cost}
          {cost !== '—' && usd && <span className="ml-2 text-ink-3">{usd}</span>}
        </span>
      ),
    },
    { label: 'Completed', testId: 'cycle-completed', value: run.completedAt ? formatTimestampUk(run.completedAt) : null },
  ];
}

/**
 * The cycle panel (plan §5.2, R2b): everything the old Pipeline Runs detail showed, in sections that appear only when
 * they have data. Title is the cycle's name, then the meta, a waiting box (running) or a failure box (degraded or
 * failed), the phases, the batches, and a footer with the batch cost and the
 * completed time. A batch row opens that batch's job-run panel.
 *
 * <p>The footer's cost is the detail's own ({@code costMicroDollars}, {@code costGbpRate}: the batch cost by the list
 * row's rule); zero or absent reads as an em dash, never as a zero amount.
 *
 * @param {object} props
 * @param {object|null} props.detail the cycle detail ({@code run}, {@code phases}, {@code batches})
 * @param {object|null} [props.item] the cycle's list row, when it is on the loaded page (its served name)
 * @param {boolean} props.loading true until the cycle arrives
 * @param {string|null} [props.error] why it could not load
 * @param {boolean} [props.notFound] true when the server has no such cycle
 * @param {number|null} [props.fetchedAt] when the cycle was last read (the real clock), for "Checked {when}"
 * @param {number} props.id the cycle id (the panel's title while loading)
 * @param {() => void} props.onRefresh re-reads the cycle
 * @param {() => void} props.onClose closes the panel
 * @param {(jobRunId: number) => void} props.onOpenBatch opens a batch's job-run panel
 */
export default function CyclePanel({
  detail = null, item = null, loading, error = null, notFound = false, fetchedAt = null, id, onRefresh, onClose,
  onOpenBatch,
}) {
  if (!detail) {
    return (
      <PanelShell
        title={`Cycle #${id}`}
        onClose={onClose}
        testIdPrefix="cycle-panel"
        headerAction={error && !loading ? <RefreshAction onRefresh={onRefresh} /> : null}
      >
        <PanelStateText
          testId="cycle-panel-state"
          loading={loading}
          error={error}
          notFound={notFound}
          goneText="This cycle no longer exists."
        />
      </PanelShell>
    );
  }

  const { run } = detail;
  const status = cycleStatusView(run.status);

  return (
    <PanelShell
      title={cycleName(run, item)}
      subtitle={<span data-testid="cycle-panel-meta">{cycleMetaLine(run, status.label)}</span>}
      onClose={onClose}
      testIdPrefix="cycle-panel"
      headerAction={<RefreshAction onRefresh={onRefresh} />}
      footer={(
        <div className="px-[18px] py-3 max-[639px]:px-4" data-testid="cycle-footer">
          <KvList items={cycleFooterItems(detail)} />
        </div>
      )}
    >
      {error && (
        <p className="border-b border-line px-[18px] py-2 text-row text-danger max-[639px]:px-4" data-testid="cycle-panel-error">
          {error}
        </p>
      )}
      <WaitingBox detail={detail} fetchedAt={fetchedAt} />
      <FailureBox run={run} />
      <CyclePhases detail={detail} />
      <CycleBatches batches={detail.batches ?? []} onOpen={onOpenBatch} />
    </PanelShell>
  );
}

CyclePanel.propTypes = {
  detail: PropTypes.shape({
    run: PropTypes.object.isRequired,
    phases: PropTypes.arrayOf(PropTypes.object),
    batches: PropTypes.arrayOf(PropTypes.object),
    costMicroDollars: PropTypes.number,
    costGbpRate: PropTypes.number,
  }),
  item: PropTypes.object,
  loading: PropTypes.bool.isRequired,
  error: PropTypes.string,
  notFound: PropTypes.bool,
  fetchedAt: PropTypes.number,
  id: PropTypes.number.isRequired,
  onRefresh: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onOpenBatch: PropTypes.func.isRequired,
};
