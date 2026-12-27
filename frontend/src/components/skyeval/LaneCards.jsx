import PropTypes from 'prop-types';
import { modelLabel } from '../../utils/modelLabels.js';
import {
  comparedTone, formatAgo, formatGbp, formatMonthlyGbp, formatPct, formatPts, laneBarState, laneMonthlyGbp,
} from '../../utils/skyEval.js';
import { CARD_CLASS, ModelName, ProdTag, Swatch, VersionTag } from './parts.jsx';

const COMPARED_TONE_TEXT = {
  better: 'text-ok',
  worse: 'text-caution',
  neutral: 'text-ink-2',
};

const BAR_BASE = 'flex flex-wrap items-center gap-2.5 rounded-lg border px-[11px] py-2 text-ctl';
const BAR_CLASS = {
  held: `${BAR_BASE} border-[color-mix(in_srgb,var(--color-ok)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-ok)_8%,transparent)]`,
  dropped: `${BAR_BASE} border-[color-mix(in_srgb,var(--color-danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_8%,transparent)]`,
  unchecked: `${BAR_BASE} border-[color-mix(in_srgb,var(--color-caution)_40%,transparent)] bg-[color-mix(in_srgb,var(--color-caution)_8%,transparent)]`,
  neutral: `${BAR_BASE} border-line bg-surface`,
};

const LINK_CLASS =
  'ml-auto cursor-pointer text-row text-tide hover:text-tide-light focus-visible:outline-2 focus-visible:outline-focus';

/** One cell of the four-cell stat strip. */
function Stat({ label, value, sub, testId }) {
  return (
    <div className="flex min-w-0 flex-col bg-surface px-2.5 py-[9px]" data-testid={testId}>
      <span className="text-row leading-snug text-ink-3">{label}</span>
      <b className="tabular-nums text-[19px] font-medium">{value}</b>
      <span className="text-row leading-snug text-ink-3">{sub}</span>
    </div>
  );
}

Stat.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.node.isRequired,
  sub: PropTypes.node.isRequired,
  testId: PropTypes.string.isRequired,
};

/**
 * The verdict card: the served headline, then the served per-model before and after, the commit's message and age,
 * and a note when a model not used in production dropped.
 *
 * @param {object} props
 * @param {object} props.verdict the served verdict
 * @param {object|null} props.head the running build
 * @param {Array<object>} props.models the served model rows
 * @param {Date} props.now the moment ages are measured to
 */
export function VerdictCard({ verdict, head, models, now }) {
  const lines = verdict.lines.filter((l) => l.afterPct != null);
  const nonProdDropped = verdict.droppedNonProduction
    ? models.filter((m) => m.status === 'DROPPED' && m.lanes.length === 0)
    : [];
  return (
    <section className={`${CARD_CLASS} gap-3`} data-testid="sky-eval-verdict" data-kind={verdict.kind}>
      <h2 className="text-[22px] font-extrabold leading-tight tracking-[-0.01em] text-pretty" data-testid="sky-eval-verdict-headline">
        {verdict.headline}
      </h2>
      <p className="max-w-[800px] text-read text-ink-2 text-pretty" data-testid="sky-eval-verdict-body">
        {head?.sha && (
          <>
            {head.message && <b className="font-medium text-ink">{head.message}</b>}
            {' '}({head.shortSha}{head.committedAt ? `, ${formatAgo(head.committedAt, now)}` : ''}).{' '}
          </>
        )}
        {lines.map((l, i) => (
          <span key={l.model}>
            {i > 0 && ', '}
            {l.label}
            {l.beforePct != null && ` ${formatPct(l.beforePct)} →`}
            {' '}<b className="font-medium text-ink">{formatPct(l.afterPct)}</b>
          </span>
        ))}
        {lines.length > 0 && '.'}
        {nonProdDropped.map((m) => (
          <span key={m.model}>
            {' '}{m.label} dropped from {formatPct(m.previousVersionPct)} to{' '}
            <b className="font-medium text-ink">{formatPct(m.onHeadPct)}</b>, but it isn&apos;t used in
            production.
          </span>
        ))}
      </p>
    </section>
  );
}

VerdictCard.propTypes = {
  verdict: PropTypes.shape({
    kind: PropTypes.string.isRequired,
    headline: PropTypes.string.isRequired,
    lines: PropTypes.array.isRequired,
    droppedNonProduction: PropTypes.bool.isRequired,
  }).isRequired,
  head: PropTypes.object,
  models: PropTypes.array.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
};

/** The lane card's status bar: held, dropped, not checked on HEAD, or nothing to compare. */
function StatusBar({ stats, head, onRunCheck, onSeeFixtures }) {
  const state = laneBarState(stats);
  const tag = head?.sha ? <VersionTag shortSha={head.shortSha} /> : null;
  if (!head?.sha) {
    return <div className={BAR_CLASS.neutral} data-testid="sky-eval-lane-status" data-state="unknown">This build has no version recorded.</div>;
  }
  if (state === 'unchecked') {
    return (
      <div className={BAR_CLASS.unchecked} data-testid="sky-eval-lane-status" data-state="unchecked">
        <span>Not checked on {tag} yet.</span>
        <button type="button" className={LINK_CLASS} onClick={() => onRunCheck([stats.model])} data-testid="sky-eval-lane-run-check">
          Run a check
        </button>
      </div>
    );
  }
  if (state === 'dropped') {
    return (
      <div className={BAR_CLASS.dropped} data-testid="sky-eval-lane-status" data-state="dropped">
        <span>
          Dropped {formatPts(stats.deltaPts)} after {tag} ({formatPct(stats.previousVersionPct)} {'→'} {formatPct(stats.onHeadPct)}).
        </span>
        <button type="button" className={LINK_CLASS} onClick={() => onSeeFixtures(stats.model)} data-testid="sky-eval-lane-see-fixtures">
          See which fixtures
        </button>
      </div>
    );
  }
  if (state === 'held') {
    return (
      <div className={BAR_CLASS.held} data-testid="sky-eval-lane-status" data-state="held">
        <span>
          Held after {tag}: {formatPct(stats.previousVersionPct)} {'→'} {formatPct(stats.onHeadPct)} over {stats.onHeadRuns} run{stats.onHeadRuns === 1 ? '' : 's'}.
        </span>
      </div>
    );
  }
  return (
    <div className={BAR_CLASS.neutral} data-testid="sky-eval-lane-status" data-state="baseline">
      <span>Nothing to compare {tag} with yet: no earlier version of this model was checked.</span>
    </div>
  );
}

StatusBar.propTypes = {
  stats: PropTypes.object,
  head: PropTypes.object,
  onRunCheck: PropTypes.func.isRequired,
  onSeeFixtures: PropTypes.func.isRequired,
};

/** The lane card's four-cell stat strip. {@code stats} is undefined when the lane model has no served row. */
function LaneStats({ stats, head, runType }) {
  const monthly = laneMonthlyGbp(stats, runType);
  const ranOnHead = stats?.onHeadRuns > 0 && head?.sha != null;
  const runsWord = stats?.onHeadRuns === 1 ? 'run' : 'runs';
  const hasRatings = stats?.last4Ratings > 0;
  return (
    <div className="grid grid-cols-4 gap-px overflow-hidden rounded-ctl border border-line bg-line max-[559px]:grid-cols-2" data-testid="sky-eval-lane-stats">
      <Stat
        label="Today's version"
        value={formatPct(stats?.onHeadPct)}
        sub={ranOnHead ? `${stats.onHeadRuns} ${runsWord} · ${head.shortSha}` : 'not run yet'}
        testId="sky-eval-lane-stat-head"
      />
      <Stat label="Last 4 weekly" value={formatPct(stats?.last4WeeklyPct)} sub="in band" testId="sky-eval-lane-stat-weekly" />
      <Stat
        label="Misses, last 4"
        value={hasRatings ? (
          <>
            {stats.last4Below} <small className="text-meta text-ink-3">below</small>{' '}
            {stats.last4Above} <small className="text-meta text-ink-3">above</small>
          </>
        ) : '—'}
        sub={hasRatings ? `of ${stats.last4Ratings} ratings` : 'no weekly runs yet'}
        testId="sky-eval-lane-stat-misses"
      />
      <Stat label="Per month" value={formatGbp(monthly)} sub={monthly == null ? 'see All models' : 'estimate'} testId="sky-eval-lane-stat-cost" />
    </div>
  );
}

LaneStats.propTypes = {
  stats: PropTypes.object,
  head: PropTypes.object,
  runType: PropTypes.string.isRequired,
};

/** One "Compared with" row: another model's figures against the lane model's. */
function ComparedRow({ compared, runType, head }) {
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_64px_76px_76px] items-center gap-2.5 border-t border-line py-1.5 text-row max-[479px]:grid-cols-[minmax(0,1fr)_40px_54px_66px] max-[479px]:gap-1.5"
      data-testid={`sky-eval-compared-${runType}-${compared.model}`}
    >
      <span className="flex min-w-0 flex-wrap items-center gap-[7px]">
        <ModelName model={compared.model} />
        {compared.lanes.length > 0 && <ProdTag />}
      </span>
      <span className="text-right tabular-nums text-xs">{formatPct(compared.last4WeeklyPct)}</span>
      <span className={`text-right tabular-nums text-xs ${COMPARED_TONE_TEXT[comparedTone(compared.deltaPts)]}`} data-testid="sky-eval-compared-pts">
        {formatPts(compared.deltaPts)}
      </span>
      <span className="text-right tabular-nums text-xs" data-testid="sky-eval-compared-monthly">{formatMonthlyGbp(compared.monthlyGbp)}</span>
      {compared.fellToOnHeadPct != null && (
        <span className="col-span-full -mt-0.5 pl-[15px] text-row text-caution" data-testid="sky-eval-compared-fell">
          Fell to {formatPct(compared.fellToOnHeadPct)} on {head?.shortSha ?? 'this version'}
        </span>
      )}
    </div>
  );
}

ComparedRow.propTypes = {
  compared: PropTypes.shape({
    model: PropTypes.string.isRequired,
    lanes: PropTypes.array.isRequired,
    last4WeeklyPct: PropTypes.number,
    deltaPts: PropTypes.number,
    monthlyGbp: PropTypes.number,
    fellToOnHeadPct: PropTypes.number,
  }).isRequired,
  runType: PropTypes.string.isRequired,
  head: PropTypes.object,
};

/**
 * One production lane: label, model, purpose, the stat strip, the status bar, the "Compared with" rows and the
 * stale-models footnote. Everything shown is served; this only lays it out.
 *
 * @param {object} props
 * @param {object} props.lane the served lane
 * @param {object|undefined} props.stats the lane model's row in {@code models}
 * @param {Array<object>} props.models every served model row (for the stale footnote)
 * @param {object|null} props.head the running build
 * @param {Date} props.now the moment ages are measured to
 * @param {(models: string[]) => void} props.onRunCheck opens the Run a check panel prefilled
 * @param {(model: string) => void} props.onSeeFixtures opens the Fixtures tab on that model
 */
export function LaneCard({ lane, stats, models, head, now, onRunCheck, onSeeFixtures }) {
  const stale = models.filter((m) => !m.fresh && m.lastTestedAt != null && m.model !== lane.model);
  const hasHead = head?.sha != null;
  return (
    <section className={CARD_CLASS} data-testid={`sky-eval-lane-${lane.runType}`}>
      <div className="flex flex-col gap-0.5">
        <span className="text-kicker font-semibold text-ink-3">{lane.label}</span>
        <span className="flex items-center gap-[9px] text-[22px] font-extrabold leading-tight">
          <Swatch model={lane.model} large />
          {modelLabel(lane.model)}
        </span>
        <span className="text-row text-ink-3">{lane.purpose}</span>
        <a
          href={`#manage/models/${lane.runType}`}
          aria-label={`Change the ${lane.label} model in Model Config`}
          className="self-start text-xs text-tide underline hover:text-tide-light focus-visible:outline-2 focus-visible:outline-focus max-[639px]:inline-flex max-[639px]:min-h-11 max-[639px]:items-center"
          data-testid={`sky-eval-lane-change-model-${lane.runType}`}
        >
          Change model
        </a>
      </div>

      <LaneStats stats={stats} head={head} runType={lane.runType} />

      <StatusBar stats={stats} head={head} onRunCheck={onRunCheck} onSeeFixtures={onSeeFixtures} />

      <div className="flex flex-col" data-testid="sky-eval-lane-compared">
        <span className="pb-1 text-kicker font-semibold text-ink-3">
          Compared with, last 4 weekly
        </span>
        {lane.compared.map((c) => (
          <ComparedRow key={c.model} compared={c} runType={lane.runType} head={head} />
        ))}
      </div>

      {stale.length > 0 && (
        <p className="text-xs text-ink-3 text-pretty" data-testid="sky-eval-lane-stale">
          {stale.map((m) => `${modelLabel(m.model)} last tested ${formatAgo(m.lastTestedAt, now)}`).join(', ')}.{' '}
          <button
            type="button"
            className="cursor-pointer text-xs text-tide hover:text-tide-light focus-visible:outline-2 focus-visible:outline-focus"
            onClick={() => onRunCheck(stale.map((m) => m.model))}
            data-testid="sky-eval-lane-check-stale"
          >
            Check {stale.length > 1 ? 'them' : 'it'}{hasHead ? ` on ${head.shortSha}` : ''}
          </button>
        </p>
      )}
    </section>
  );
}

LaneCard.propTypes = {
  lane: PropTypes.shape({
    runType: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    purpose: PropTypes.string.isRequired,
    model: PropTypes.string.isRequired,
    compared: PropTypes.array.isRequired,
  }).isRequired,
  stats: PropTypes.object,
  models: PropTypes.array.isRequired,
  head: PropTypes.object,
  now: PropTypes.instanceOf(Date).isRequired,
  onRunCheck: PropTypes.func.isRequired,
  onSeeFixtures: PropTypes.func.isRequired,
};
