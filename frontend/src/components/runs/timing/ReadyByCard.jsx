import PropTypes from 'prop-types';
import { formatClockUk } from '../../../utils/runsView.js';
import { SCHEDULER_HREF, formatMinutes } from '../../../utils/runsTiming.js';
import { isCycleType } from '../../../utils/runsDay.js';

const CARD = 'rounded-xl border border-line bg-surface p-4 max-[639px]:px-3';

/** The card's note: small, quiet. */
function Note({ children, testId }) {
  return <p className="mt-3 text-row leading-relaxed text-ink-2" data-testid={testId}>{children}</p>;
}

Note.propTypes = { children: PropTypes.node.isRequired, testId: PropTypes.string.isRequired };

/** The Sunrise line: the clock and the slack at the 9-in-10 line, "short" when it is negative. */
function sunriseText(timing) {
  const clock = formatClockUk(timing.sunriseToday);
  const slack = timing.slackAtP90Minutes;
  if (slack == null) return `${clock} today`;
  return slack >= 0
    ? `${clock} today · ${formatMinutes(slack)} of slack at the 9-in-10 line`
    : `${clock} today · ${formatMinutes(-slack)} short at the 9-in-10 line`;
}

/** The Afternoon refresh without a sunset trigger: there is nothing to replay, so it links to the Scheduler. */
function AfternoonCard({ timing }) {
  const { typeLabel } = timing;
  const sunrise = timing.trigger?.solarEvent === 'SUNRISE';
  return (
    <section className={CARD} data-testid="runs-ready-card">
      <h3 className="text-ctl font-semibold text-ink">Plan around sunset</h3>
      <Note testId="runs-ready-fixed">
        {sunrise
          ? `${typeLabel} starts relative to sunrise, not sunset, so there is no sunset start to plan.`
          : `${typeLabel} has no sun-relative trigger, so there is nothing to plan around.`}{' '}
        Switch it to a sunset trigger in the Scheduler to use the planner.
      </Note>
      <a href={SCHEDULER_HREF} className="btn-secondary mt-3 inline-flex items-center text-xs max-[639px]:min-h-11" data-testid="runs-ready-scheduler">
        Open in Scheduler
      </a>
    </section>
  );
}

AfternoonCard.propTypes = {
  timing: PropTypes.shape({ typeLabel: PropTypes.string.isRequired, trigger: PropTypes.object }).isRequired,
};

/** A type that is not a cycle: where it sits after one, or why it has no ready-by time. */
function ChainCard({ type, typeLabel }) {
  const chained = type === 'ASK_READY' || type === 'BRIEFING';
  return (
    <section className={CARD} data-testid="runs-ready-card">
      <h3 className="text-ctl font-semibold text-ink">Where it sits in the chain</h3>
      <p className="mt-3 text-ctl leading-relaxed text-ink-2" data-testid="runs-ready-explainer">
        {chained ? (
          <>
            {typeLabel} runs after each cycle finishes, so its finish time depends on the cycle before it. Pick a cycle
            above and use <strong className="font-semibold text-ink">Until answers ready</strong> to see the whole chain.
          </>
        ) : (
          `${typeLabel} is the test harness: it runs on its own and is not part of any cycle, so there is no ready-by time to show.`
        )}
      </p>
    </section>
  );
}

ChainCard.propTypes = { type: PropTypes.string.isRequired, typeLabel: PropTypes.string.isRequired };

/**
 * The left-hand card of the Timing view's lower row when there is no sunset planner. Four cases, all from the served
 * response (nothing is recomputed here):
 * <ul>
 *   <li>Overnight and Evening cycles: "When results are ready", the facts (Starts, Typical, 9 in 10 nights, Worst and,
 *       for Overnight, Sunrise today with the slack at the 9-in-10 line) and the fixed-time note. With no fire today
 *       the times are not served, and the card says so.</li>
 *   <li>Afternoon refresh without a sunset trigger (it is on a cron time, or off sunrise): the planner has nothing to
 *       replay, so the card says it runs at a fixed time and links to the Scheduler.</li>
 *   <li>Ask ready answers and Daily briefing: they run after a cycle, so the card points to "Until answers ready".</li>
 *   <li>Sky eval: a test harness, not part of any cycle.</li>
 * </ul>
 *
 * @param {object} props
 * @param {object} props.timing the served {@code RunTimingResponse}
 */
export default function ReadyByCard({ timing }) {
  const { type, typeLabel } = timing;

  if (type === 'AFTERNOON') return <AfternoonCard timing={timing} />;
  if (!isCycleType(type)) return <ChainCard type={type} typeLabel={typeLabel} />;

  const fixed = timing.startsAt != null;
  return (
    <section className={CARD} data-testid="runs-ready-card">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-ctl font-semibold text-ink">When results are ready</h3>
        {fixed && <span className="tabular-nums text-meta text-ink-2" data-testid="runs-ready-trigger">Fixed time {'·'} {formatClockUk(timing.startsAt)}</span>}
      </div>
      {fixed ? (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-row" data-testid="runs-ready-facts">
          <dt className="text-ink-2">Starts</dt>
          <dd className="tabular-nums text-ink">{formatClockUk(timing.startsAt)}</dd>
          {timing.typicalReadyAt && (
            <>
              <dt className="text-ink-2">Typical</dt>
              <dd className="tabular-nums text-ink">ready {formatClockUk(timing.typicalReadyAt)}</dd>
            </>
          )}
          {timing.p90ReadyAt && (
            <>
              <dt className="text-ink-2">9 in 10 nights</dt>
              <dd className="tabular-nums text-ink">ready by {formatClockUk(timing.p90ReadyAt)}</dd>
            </>
          )}
          {timing.worstReadyAt && (
            <>
              <dt className="text-ink-2">Worst</dt>
              <dd className="tabular-nums text-ink">ready {formatClockUk(timing.worstReadyAt)}</dd>
            </>
          )}
          {timing.sunriseToday && (
            <>
              <dt className="text-ink-2">Sunrise</dt>
              <dd className="tabular-nums text-ink" data-testid="runs-ready-sunrise">{sunriseText(timing)}</dd>
            </>
          )}
        </dl>
      ) : (
        <Note testId="runs-ready-nofire">No {typeLabel} is scheduled today, so there are no times to show.</Note>
      )}
      {fixed && timing.readyBasis === 'cycle' && (
        <Note testId="runs-ready-basis">
          No run has a linked Ask ready answers run yet, so these times use the cycle{'’'}s own length.
        </Note>
      )}
      <Note testId="runs-ready-note">
        This cycle runs at a fixed time, so there is no sun-relative trigger to tune. The planner appears for Afternoon refresh.
      </Note>
    </section>
  );
}

ReadyByCard.propTypes = {
  timing: PropTypes.shape({
    type: PropTypes.string.isRequired,
    typeLabel: PropTypes.string.isRequired,
    trigger: PropTypes.object,
    startsAt: PropTypes.string,
    typicalReadyAt: PropTypes.string,
    p90ReadyAt: PropTypes.string,
    worstReadyAt: PropTypes.string,
    readyBasis: PropTypes.string,
    sunriseToday: PropTypes.string,
    slackAtP90Minutes: PropTypes.number,
  }).isRequired,
};
