import { useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import CostChangeTable from './CostChangeTable.jsx';
import DailySpendChart from './DailySpendChart.jsx';
import {
  SkeletonBlock, ViewError, ViewSkeleton, ViewStaleNote,
} from '../RunsViewState.jsx';
import {
  TEST_SWATCH, allTimeBody, allTimeHeadline, testingLine, testingOf, verdictBody, verdictHeadline,
} from '../../../utils/runsCost.js';

const CARD = 'rounded-xl border border-line bg-surface p-4 max-[639px]:px-3';

/**
 * The verdict card ("have my costs snowballed?"): a serif headline from the served direction and percent, and a body
 * that joins the served fields into the handoff's sentence template, the figures and type names in bold.
 */
function VerdictCard({ data, showTesting, onShowTestingChange }) {
  const hasSpend = Number(data.totals.lastGbp) > 0 || Number(data.totals.priorGbp) > 0;
  const allTime = data.allTime === true;
  const testing = testingOf(data);
  const appLabel = testing != null;
  const body = allTime ? allTimeBody(data, appLabel) : verdictBody(data);
  return (
    <section className={CARD} data-testid="runs-cost-verdict">
      <h3 className="text-[24px] font-extrabold leading-tight text-ink max-[639px]:text-[20px]" data-testid="runs-cost-headline">
        {allTime ? allTimeHeadline(data, appLabel) : verdictHeadline(data.verdict, data.rangeDays, hasSpend, appLabel)}
      </h3>
      {hasSpend && (
        <p className="mt-2 text-read leading-relaxed text-ink-2" data-testid="runs-cost-body">
          {body.map((run, i) => (
            run.bold ? <strong key={i} className="font-semibold text-ink">{run.text}</strong> : <span key={i}>{run.text}</span>
          ))}
        </p>
      )}
      {testing && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-ctl text-ink-2" data-testid="runs-cost-testing-line">
          <i className={`size-2.5 shrink-0 rounded-xs ${TEST_SWATCH.SKY}`} aria-hidden="true" />
          <span>
            {testingLine(data).map((run, i) => (
              run.bold ? <strong key={i} className="font-semibold text-ink">{run.text}</strong> : <span key={i}>{run.text}</span>
            ))}
          </span>
          <span aria-hidden="true">{'·'}</span>
          <button
            type="button"
            className="cursor-pointer tabular-nums text-row text-test-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-focus max-[639px]:min-h-11"
            aria-pressed={showTesting}
            onClick={() => onShowTestingChange(!showTesting)}
            data-testid="runs-cost-testing-toggle"
          >
            {showTesting ? 'hide in chart' : 'show in chart'}
          </button>
        </p>
      )}
      {data.totals.costComplete === false && (
        <p className="mt-2 tabular-nums text-meta text-caution" data-testid="runs-cost-incomplete">
          Some runs are still accruing cost, so these figures may rise.
        </p>
      )}
    </section>
  );
}

VerdictCard.propTypes = {
  data: PropTypes.object.isRequired,
  showTesting: PropTypes.bool.isRequired,
  onShowTestingChange: PropTypes.func.isRequired,
};

/**
 * Keeps the height an element last had while its contents load, so the button just pressed does not move up and back.
 * It is measured, so it is set on the node rather than as a class.
 *
 * @param {boolean} loading whether the contents are loading
 * @param {'height'|'minHeight'} property which of the two to hold
 * @returns {{current: HTMLElement|null}} for the element
 */
function useHeldHeight(loading, property) {
  const ref = useRef(null);
  const last = useRef(0);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style[property] = loading && last.current ? `${last.current}px` : '';
    if (!loading) last.current = node.offsetHeight;
  });
  return ref;
}

/**
 * A Retry that works takes itself down, so focus goes from the page to the period button that is pressed.
 *
 * @returns {() => void} Retry's press
 */
function useRetryFocus(cost, range, rootRef) {
  const retried = useRef(false);
  const { data, error } = cost;
  useLayoutEffect(() => {
    if (!retried.current || !data || error) return;
    retried.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    rootRef.current?.querySelector(`[data-testid="runs-cost-range-${range}"]`)?.focus({ preventScroll: true });
  }, [data, error, range, rootRef]);
  const again = async () => {
    retried.current = true;
    // A Retry that fails moves no focus, then or at a later answer.
    if ((await cost.refresh()) === false) retried.current = false;
  };
  return () => { void again(); };
}

/** Above the chart card: the verdict, or what stands in its place while the period loads or after it has failed. */
function AboveChart({
  cost, showTesting, onShowTestingChange, onRetry,
}) {
  const { data, error } = cost;
  if (data) {
    return (
      <>
        {error && <ViewStaleNote message={error} onRetry={onRetry} testId="runs-cost-stale" />}
        <VerdictCard data={data} showTesting={showTesting} onShowTestingChange={onShowTestingChange} />
      </>
    );
  }
  if (error) return <ViewError message={error} onRetry={onRetry} testId="runs-cost-error" />;
  return (
    <>
      <p className="sr-only">Loading{'…'}</p>
      <SkeletonBlock className="min-h-0 grow basis-[110px]" />
    </>
  );
}

AboveChart.propTypes = {
  cost: PropTypes.shape({ data: PropTypes.object, error: PropTypes.string }).isRequired,
  onRetry: PropTypes.func.isRequired,
  showTesting: PropTypes.bool.isRequired,
  onShowTestingChange: PropTypes.func.isRequired,
};

/**
 * Operations → Runs → Cost trends (runs-deep-dive-plan.md §4 D4): the verdict card, the daily spend chart and the
 * "where the change came from" table, for the last 7, 14, 30, 60 or 90 full UK days against the same number before,
 * or for all time (the Runs history up to yesterday, with nothing to compare with). The
 * server serves every figure and the verdict's parts (R-D1); this view words and draws them. Every state of F13:
 * a loading skeleton (on a change of period, round the chart card's header and buttons, which stay), an error with
 * Retry (a failed refresh over an answer on screen keeps the answer and says so), and a period that spent nothing.
 *
 * @param {object} props
 * @param {{data: object|null, loading: boolean, error: string|null, refresh: () => void}} props.cost the served data
 * @param {number|'all'} props.range the period in days, or {@code 'all'}
 * @param {(days: number|'all') => void} props.onRangeChange picks a period
 * @param {string|null} props.selected the picked types as a comma-separated list, or null for all
 * @param {(types: string|null) => void} props.onSelect picks types (the new list; null clears)
 * @param {(date: string) => void} props.onOpenDay opens a day in the Day view
 */
export default function RunsCostView({ cost, range, onRangeChange, selected, onSelect, onOpenDay }) {
  // The CI prompt tests layer: off by default, local to this view and not persisted. The headline link and the chart's
  // chip are the two controls of this one flag.
  const [showTesting, setShowTesting] = useState(false);
  const { data } = cost;
  // Once a period has been answered, the chart card and its buttons stay mounted through the next one's load or failure:
  // swapping the whole view for a skeleton dropped the focus of the button just pressed.
  const [answered, setAnswered] = useState(false);
  if (data && !answered) setAnswered(true);
  const loading = !data && !cost.error;
  const viewRef = useHeldHeight(loading, 'minHeight');
  const aboveRef = useHeldHeight(loading, 'height');
  const retry = useRetryFocus(cost, range, viewRef);
  if (!data && !answered) {
    if (cost.error) return <ViewError message={cost.error} onRetry={retry} testId="runs-cost-error" />;
    return <ViewSkeleton testId="runs-cost-loading" />;
  }
  return (
    <div
      ref={viewRef}
      className="flex flex-col gap-4"
      data-testid={loading ? 'runs-cost-loading' : 'runs-cost-view'}
      aria-busy={loading || undefined}
    >
      <div ref={aboveRef} className="flex flex-col gap-4">
        <AboveChart cost={cost} showTesting={showTesting} onShowTestingChange={setShowTesting} onRetry={retry} />
      </div>
      <DailySpendChart
        data={data}
        loading={loading}
        showTesting={showTesting}
        onShowTestingChange={setShowTesting}
        selected={selected}
        onSelect={onSelect}
        range={range}
        onRangeChange={onRangeChange}
        onOpenDay={onOpenDay}
      />
      {data && <CostChangeTable data={data} selected={selected} onSelect={onSelect} />}
      {loading && <SkeletonBlock className="h-[260px]" />}
    </div>
  );
}

RunsCostView.propTypes = {
  cost: PropTypes.shape({
    data: PropTypes.object,
    loading: PropTypes.bool.isRequired,
    error: PropTypes.string,
    refresh: PropTypes.func.isRequired,
  }).isRequired,
  range: PropTypes.oneOfType([PropTypes.number, PropTypes.oneOf(['all'])]).isRequired,
  onRangeChange: PropTypes.func.isRequired,
  selected: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  onOpenDay: PropTypes.func.isRequired,
};
