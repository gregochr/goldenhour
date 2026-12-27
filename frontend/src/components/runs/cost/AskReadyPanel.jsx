import PropTypes from 'prop-types';
import { ViewError, ViewStaleNote } from '../RunsViewState.jsx';
import { ASK_METRICS_DAYS } from '../../../hooks/useRunsServed.js';
import { formatGbp } from '../../../utils/runsDay.js';

const CARD = 'rounded-xl border border-line bg-surface p-4 max-[639px]:px-3';
const COUNT_HEAD = 'w-11 py-1.5 pl-2 text-right font-semibold';
const COUNT_CELL = 'py-1.5 pl-2 text-right align-top tabular-nums text-ink';

/** "28 December" from an ISO date. */
const dayMonth = (iso) => new Date(`${iso}T00:00:00Z`)
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Each ready question with how often its answer was opened, or the line that says none was. */
function Opens({ questions }) {
  if (questions.every((q) => q.opens === 0)) {
    return (
      <p className="mt-2 text-row text-ink-2" data-testid="runs-ask-none">
        {`No ready question has been opened in the last ${ASK_METRICS_DAYS} days`}
      </p>
    );
  }
  return (
    <table className="mt-2 w-full table-fixed border-collapse text-left text-row" data-testid="runs-ask-table">
      <thead>
        <tr className="border-b border-line text-kicker text-ink-2">
          <th scope="col" className="py-1.5 font-semibold">Question</th>
          <th scope="col" className={COUNT_HEAD}>You</th>
          <th scope="col" className={COUNT_HEAD}>Pro</th>
        </tr>
      </thead>
      <tbody>
        {questions.map((q) => (
          <tr key={q.id} className="border-t border-line first:border-t-0" data-testid={`runs-ask-row-${q.id}`}>
            <th scope="row" className="py-1.5 align-top font-normal text-ink-2">{q.text}</th>
            <td className={COUNT_CELL}>{q.adminOpens}</td>
            <td className={COUNT_CELL}>{q.proOpens}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

Opens.propTypes = {
  questions: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    text: PropTypes.string.isRequired,
    opens: PropTypes.number.isRequired,
    adminOpens: PropTypes.number.isRequired,
    proOpens: PropTypes.number.isRequired,
  })).isRequired,
};

/** The card under its title: every state shares the heading. */
function Card({ children }) {
  return (
    <section className={CARD} data-testid="runs-ask-ready">
      <h3 className="text-title font-extrabold text-ink">{`Ask ready questions, last ${ASK_METRICS_DAYS} days`}</h3>
      {children}
    </section>
  );
}

Card.propTypes = { children: PropTypes.node.isRequired };

/**
 * Operations → Runs → Cost trends: how often the admin and Pro readers opened each Ask ready answer, how many typed
 * questions a ready answer covered, and what the ready and typed answers cost (ask-follow-ups-plan.md §4). Read only;
 * the server counts, serves and converts every figure. Nothing is drawn while Ask is switched off.
 *
 * @param {object} props
 * @param {{data: object|null, loading: boolean, error: string|null, refresh: () => void}} props.ask the served data
 */
export default function AskReadyPanel({ ask }) {
  const {
    data, loading, error, refresh,
  } = ask;
  if (data?.off) return null;
  if (!data) {
    if (error) {
      return <ViewError message={`Could not load the Ask figures (${error})`} onRetry={refresh} testId="runs-ask-error" />;
    }
    if (!loading) return null;
    return (
      <Card>
        <p className="mt-2 text-row text-ink-2" data-testid="runs-ask-loading">Loading the Ask figures{'…'}</p>
      </Card>
    );
  }
  const since = data.readyOpensSince;
  return (
    <Card>
      {error && <ViewStaleNote message={`Ask figures: ${error}`} onRetry={refresh} testId="runs-ask-stale" />}
      <p className="mt-1 text-row text-ink-2">How often each ready answer was opened.</p>
      {since != null && since > data.from && (
        <p className="mt-1 text-row text-ink-2" data-testid="runs-ask-since">{`Counted since ${dayMonth(since)}.`}</p>
      )}
      <Opens questions={data.readyOpens} />
      <p className="mt-3 tabular-nums text-row text-ink-2" data-testid="runs-ask-matched">
        {`Typed questions that a ready answer covered: ${data.outcomes.READY_MATCH} (yours included)`}
      </p>
      <p className="mt-1 tabular-nums text-row text-ink-2" data-testid="runs-ask-spend">
        {`In the last ${ASK_METRICS_DAYS} days, ready answers cost ${formatGbp(data.readySpendGbp)} and typed questions ${formatGbp(data.typedSpendGbp)}.`}
      </p>
    </Card>
  );
}

AskReadyPanel.propTypes = {
  ask: PropTypes.shape({
    data: PropTypes.object,
    loading: PropTypes.bool.isRequired,
    error: PropTypes.string,
    refresh: PropTypes.func.isRequired,
  }).isRequired,
};
