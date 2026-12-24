import PropTypes from 'prop-types';
import {
  AMBER_PCT, GREEN_PCT, barWidthPct, formatAgo, formatGbp, formatPct, formatTokens, laneShortLabel,
} from '../../utils/skyEval.js';
import { Bar, CARD_CLASS, ModelName } from './parts.jsx';

// Below 900 the Used for, Misses and Last tested columns go; on a phone only the model, its last four weekly
// and the two monthly figures remain, so the figures never sit off-screen.
const ROW_GRID =
  'grid grid-cols-[minmax(0,1fr)_86px_92px_58px_52px_44px_54px_62px_62px_66px] items-center gap-1.5 max-[899px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_60px_56px_68px_72px_72px] max-[899px]:gap-2.5 max-[639px]:grid-cols-[minmax(0,1fr)_48px_60px_60px] max-[639px]:gap-1.5';

/** Bar fills by threshold: green at 97 and up, amber at 92 and up, coral below. */
function barFill(pct) {
  if (pct >= GREEN_PCT) return 'fill-ok';
  if (pct >= AMBER_PCT) return 'fill-caution';
  return 'fill-danger';
}

/** One model's row: a button that shows or hides the model in the accuracy chart; disabled with nothing to show. */
function ModelRow({ m, rated, pressed, laneLabel, onToggle, now }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={!rated}
      onClick={() => onToggle(m.model)}
      className={`${ROW_GRID} w-full cursor-pointer border-t disabled:cursor-default border-line px-1 py-[9px] text-left text-ctl enabled:hover:bg-[color-mix(in_srgb,var(--color-ink)_3%,transparent)] focus-visible:outline-2 focus-visible:outline-focus ${
        pressed ? 'bg-[color-mix(in_srgb,var(--color-ink)_5%,transparent)]' : ''
      } ${m.fresh || !rated ? '' : 'text-ink-3 opacity-70'}`}
      data-testid={`sky-eval-model-row-${m.model}`}
      data-fresh={m.fresh}
    >
      <span className={`flex items-center gap-[7px] ${m.fresh ? 'font-medium' : ''}`}>
        <ModelName model={m.model} />
      </span>
      <span className="max-[899px]:hidden">
        {m.lanes.length > 0 ? (
          <span className="whitespace-nowrap rounded border border-[color-mix(in_srgb,var(--color-home)_50%,transparent)] px-1 text-kicker font-semibold text-skyeval-version">
            {m.lanes.map(laneLabel).join(' · ')}
          </span>
        ) : (
          <span className="text-xs text-ink-3">eval only</span>
        )}
      </span>
      {m.last4WeeklyPct == null ? (
        <span className="tabular-nums text-row text-ink-3">{'—'}</span>
      ) : (
        <span className="flex items-center gap-2 tabular-nums text-row">
          {formatPct(m.last4WeeklyPct)}
          <span className="block flex-1 max-[639px]:hidden"><Bar widthPct={barWidthPct(m.last4WeeklyPct)} fillClass={barFill(m.last4WeeklyPct)} /></span>
        </span>
      )}
      <span className="text-right tabular-nums text-row max-[639px]:hidden">{formatPct(m.onHeadPct)}</span>
      <span className="text-right tabular-nums text-row max-[899px]:hidden">
        {m.last4Ratings > 0 ? `${m.last4Below} / ${m.last4Above}` : '—'}
      </span>
      <span className="text-right tabular-nums text-row max-[639px]:hidden">
        <span className="sr-only">{'£'} per run </span>{formatGbp(m.costPerRunGbp)}
      </span>
      <span className="text-right tabular-nums text-row max-[639px]:hidden" data-testid="sky-eval-model-output">
        <span className="sr-only">output tokens per rating </span>{formatTokens(m.outputTokensPerRating)}
      </span>
      <span className="text-right tabular-nums text-row" data-testid="sky-eval-model-near">
        <span className="sr-only">near-term a month </span>{formatGbp(m.nearTermMonthlyGbp)}
      </span>
      <span className="text-right tabular-nums text-row" data-testid="sky-eval-model-far">
        <span className="sr-only">far-term a month </span>{formatGbp(m.farTermMonthlyGbp)}
      </span>
      <span className="text-right tabular-nums text-row max-[899px]:hidden">
        {m.lastTestedAt ? formatAgo(m.lastTestedAt, now) : '—'}
        {!m.fresh && m.lastTestedAt && <small className="block text-meta">older version</small>}
      </span>
    </button>
  );
}

ModelRow.propTypes = {
  m: PropTypes.object.isRequired,
  rated: PropTypes.bool.isRequired,
  pressed: PropTypes.bool.isRequired,
  laneLabel: PropTypes.func.isRequired,
  onToggle: PropTypes.func.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
};

/**
 * All models: fresh models first then by accuracy (the served order), stale rows dimmed. A row is a button that
 * shows or hides the model in the accuracy chart.
 *
 * @param {object} props
 * @param {Array<object>} props.models the served model rows, in served order
 * @param {Array<object>} props.lanes the served lanes, to name each production model's lane
 * @param {object|null} props.head the running build
 * @param {string[]} props.available the models with ratings (the others cannot be shown)
 * @param {string[]} props.shown the models drawn in the chart
 * @param {(model: string) => void} props.onToggle shows or hides a model
 * @param {string[]} props.monthlyNotes the served reasons for missing monthly figures
 * @param {Date} props.now the moment ages are measured to
 */
export default function AllModelsTable({ models, lanes, head, available, shown, onToggle, monthlyNotes = [], now }) {
  const laneLabel = (runType) => laneShortLabel(lanes.find((l) => l.runType === runType)?.label ?? runType);
  return (
    <section className={CARD_CLASS} data-testid="sky-eval-all-models">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h3 className="text-sm font-semibold">All models</h3>
        <span className="tabular-nums text-meta text-ink-3">click a model to show or hide it in the chart</span>
      </div>
      <div className="overflow-x-auto">
        <div className="flex min-w-[760px] flex-col max-[899px]:min-w-[520px] max-[639px]:min-w-0">
          <div className={`${ROW_GRID} px-1 text-kicker font-semibold text-ink-3`}>
            <span>Model</span>
            <span className="max-[899px]:hidden">Used for</span>
            <span>Last 4 weekly</span>
            <span className="text-right max-[639px]:hidden">On {head?.shortSha ?? 'HEAD'}</span>
            <span className="text-right max-[899px]:hidden">Misses {'↓'}/{'↑'}</span>
            <span className="text-right max-[639px]:hidden">{'£'}/run</span>
            <span className="text-right max-[639px]:hidden">Output tokens per rating</span>
            <span className="text-right">Near-term a month</span>
            <span className="text-right">Far-term a month</span>
            <span className="text-right max-[899px]:hidden">Last tested</span>
          </div>
          {models.map((m) => (
            <ModelRow
              key={m.model}
              m={m}
              rated={available.includes(m.model)}
              pressed={available.includes(m.model) && shown.includes(m.model)}
              laneLabel={laneLabel}
              onToggle={onToggle}
              now={now}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1 text-xs text-ink-3 text-pretty" data-testid="sky-eval-monthly-notes">
        {monthlyNotes.map((note) => <p key={note}>{note}</p>)}
        <p>
          Monthly figures are estimates from logged tokens at today&apos;s prices, on sky ratings only. Run
          Config&apos;s differ because they assume every model uses the same number of tokens.
        </p>
      </div>
    </section>
  );
}

AllModelsTable.propTypes = {
  models: PropTypes.array.isRequired,
  lanes: PropTypes.array.isRequired,
  head: PropTypes.object,
  available: PropTypes.arrayOf(PropTypes.string).isRequired,
  shown: PropTypes.arrayOf(PropTypes.string).isRequired,
  onToggle: PropTypes.func.isRequired,
  monthlyNotes: PropTypes.arrayOf(PropTypes.string),
  now: PropTypes.instanceOf(Date).isRequired,
};
