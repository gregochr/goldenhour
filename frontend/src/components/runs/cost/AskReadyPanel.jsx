import PropTypes from 'prop-types';
import { ViewError, ViewStaleNote } from '../RunsViewState.jsx';
import { ASK_METRICS_DAYS } from '../../../hooks/useRunsServed.js';
import { formatUsd } from '../../../utils/runsDay.js';

const CARD = 'rounded-xl border border-line bg-surface p-4 max-[639px]:px-3';

/** Each ready question with how often its answer was opened, or the line that says none was. */
function Opens({ questions }) {
  if (questions.every((q) => q.opens === 0)) {
    return <p className="mt-2 text-row text-ink-2" data-testid="runs-ask-none">No ready question has been opened yet</p>;
  }
  return (
    <ul className="mt-2 flex flex-col gap-1">
      {questions.map((q) => (
        <li key={q.id} className="flex items-baseline justify-between gap-3 text-row text-ink-2" data-testid={`runs-ask-row-${q.id}`}>
          <span className="min-w-0">{q.text}</span>
          <span className="shrink-0 tabular-nums text-ink">{`You (admin) ${q.adminOpens} · Pro readers ${q.proOpens}`}</span>
        </li>
      ))}
    </ul>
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
 * questions a ready answer met, and what the ready and typed answers cost (ask-follow-ups-plan.md §4). Read only; the server counts and serves every figure. Nothing is
 * drawn while Ask is switched off.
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
    if (error) return <ViewError message={error} onRetry={refresh} testId="runs-ask-error" />;
    if (!loading) return null;
    return (
      <Card>
        <p className="mt-2 text-row text-ink-2" data-testid="runs-ask-loading">Loading the Ask figures{'…'}</p>
      </Card>
    );
  }
  return (
    <Card>
      {error && <ViewStaleNote message={error} onRetry={refresh} testId="runs-ask-stale" />}
      <p className="mt-1 text-row text-ink-2">How often each ready answer was opened.</p>
      <Opens questions={data.readyOpens} />
      <p className="mt-3 tabular-nums text-row text-ink-2" data-testid="runs-ask-matched">
        {`Typed questions answered by a ready answer: ${data.outcomes.READY_MATCH}`}
      </p>
      <p className="mt-1 tabular-nums text-row text-ink-2" data-testid="runs-ask-spend">
        {`Ready answers cost ${formatUsd(data.readySpendUsd)}. Typed questions cost ${formatUsd(data.typedSpendUsd)}.`}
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
