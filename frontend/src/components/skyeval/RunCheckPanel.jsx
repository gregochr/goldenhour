import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import ErrorBanner from '../shared/ErrorBanner.jsx';
import { appNow } from '../../utils/rewind.js';
import {
  RUNS_OPTIONS, estimateCheck, formatAgo, formatGbp, formatSeconds,
} from '../../utils/skyEval.js';
import { CARD_CLASS, ModelName, ProdTag, VersionTag } from './parts.jsx';
import CloseButton from '../shared/CloseButton.jsx';
import { ignoreHeldKey } from '../../utils/paidRuns.js';

const CHIP_BASE =
  'inline-flex min-h-7 cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-full border px-[11px] py-1 tabular-nums text-meta focus-visible:outline-2';
// The focus ring is inset and `on-ink` on the pressed (light) fill, where `focus` would be 1.8:1.
const CHIP_ON = `${CHIP_BASE} border-on bg-on text-on-ink focus-visible:-outline-offset-2 focus-visible:outline-on-ink`;
const CHIP_OFF = `${CHIP_BASE} border-edge bg-chip text-ink-2 hover:border-ink-3 hover:text-ink focus-visible:outline-focus`;
const SEG_BASE =
  'min-h-7 cursor-pointer whitespace-nowrap px-[11px] py-1 tabular-nums text-meta focus-visible:outline-2 disabled:cursor-default disabled:opacity-40';
// The focus ring is inset and `on-ink` on the pressed (light) fill, where `focus` would be 1.8:1.
const SEG_ON = `${SEG_BASE} bg-on text-on-ink focus-visible:-outline-offset-2 focus-visible:outline-on-ink`;
const SEG_OFF = `${SEG_BASE} text-ink-2 focus-visible:outline-focus`;

/** The label cell of one panel row. */
function RowLabel({ children }) {
  return <span className="text-xs text-ink-3 max-[699px]:-mb-1">{children}</span>;
}

RowLabel.propTypes = { children: PropTypes.node.isRequired };

/** The model chips and the "Production pair" shortcut. */
function ModelChips({ models, selected, prodModels, onToggle, onProductionPair }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Models">
      {models.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={selected.includes(m)}
          onClick={() => onToggle(m)}
          className={selected.includes(m) ? CHIP_ON : CHIP_OFF}
          data-testid={`sky-eval-check-model-${m}`}
        >
          <ModelName model={m} />
          {prodModels.includes(m) && <ProdTag />}
        </button>
      ))}
      <button
        type="button"
        onClick={onProductionPair}
        className="cursor-pointer text-xs text-tide hover:text-tide-light focus-visible:outline-2 focus-visible:outline-focus"
        data-testid="sky-eval-check-production-pair"
      >
        Production pair
      </button>
    </div>
  );
}

ModelChips.propTypes = {
  models: PropTypes.arrayOf(PropTypes.string).isRequired,
  selected: PropTypes.arrayOf(PropTypes.string).isRequired,
  prodModels: PropTypes.arrayOf(PropTypes.string).isRequired,
  onToggle: PropTypes.func.isRequired,
  onProductionPair: PropTypes.func.isRequired,
};

/** The runs-per-fixture segments. */
function RunsChoice({ runs, onChange }) {
  return (
    <div className="inline-flex w-fit overflow-hidden rounded-lg border border-edge" role="group" aria-label="Runs per fixture">
      {RUNS_OPTIONS.map((n, i) => (
        <button
          key={n}
          type="button"
          aria-pressed={runs === n}
          onClick={() => onChange(n)}
          className={`${runs === n ? SEG_ON : SEG_OFF}${i > 0 ? ' border-l border-edge' : ''}`}
          data-testid={`sky-eval-check-runs-${n}`}
        >
          {n}{n === 3 ? ' · quick' : ''}{n === 8 ? ' · same as weekly' : ''}
        </button>
      ))}
    </div>
  );
}

RunsChoice.propTypes = { runs: PropTypes.number.isRequired, onChange: PropTypes.func.isRequired };

/** All fixtures, or only those missed last time (disabled when none were). */
function FixtureChoice({ mode, total, missedCount, onChange }) {
  return (
    <div className="inline-flex w-fit overflow-hidden rounded-lg border border-edge" role="group" aria-label="Fixtures">
      <button
        type="button"
        aria-pressed={mode === 'all'}
        onClick={() => onChange('all')}
        className={mode === 'all' ? SEG_ON : SEG_OFF}
        data-testid="sky-eval-check-fixtures-all"
      >
        All {total}
      </button>
      <button
        type="button"
        aria-pressed={mode === 'missed'}
        disabled={missedCount === 0}
        onClick={() => onChange('missed')}
        className={`border-l border-edge ${mode === 'missed' ? SEG_ON : SEG_OFF}`}
        data-testid="sky-eval-check-fixtures-missed"
      >
        Missed last time {'·'} {missedCount}
      </button>
    </div>
  );
}

FixtureChoice.propTypes = {
  mode: PropTypes.oneOf(['all', 'missed']).isRequired,
  total: PropTypes.number.isRequired,
  missedCount: PropTypes.number.isRequired,
  onChange: PropTypes.func.isRequired,
};

/** The build the check will run on. */
function VersionLine({ head }) {
  const pushed = head?.committedAt ? `, pushed ${formatAgo(head.committedAt, appNow())}` : '';
  return (
    <div className="flex flex-wrap items-baseline gap-2 text-ctl" data-testid="sky-eval-check-version">
      {head?.sha ? (
        <>
          <VersionTag shortSha={head.shortSha} />
          {head.message && <span>{head.message}</span>}
          <span className="text-xs text-ink-3">
            current{pushed}
          </span>
        </>
      ) : (
        <span className="text-ink-2">version unknown</span>
      )}
    </div>
  );
}

VersionLine.propTypes = { head: PropTypes.object };

/** The estimate, Cancel and Run check. Both buttons are off while the request is in flight. */
function CheckFooter({ estimate, submitting, canRun, onCancel, onRun }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
      <span className="tabular-nums text-row text-ink-2" data-testid="sky-eval-check-estimate">
        Estimate{' '}
        <b className="font-medium text-ink" data-testid="sky-eval-check-cost">
          {estimate.costGbp == null ? 'no estimate' : `~${formatGbp(estimate.costGbp)}`}
        </b>
        {' · '}
        <b className="font-medium text-ink" data-testid="sky-eval-check-time">
          {estimate.seconds == null ? 'no estimate' : `~${formatSeconds(estimate.seconds)}`}
        </b>
        {' · '}
        <span data-testid="sky-eval-check-ratings">{estimate.ratings} ratings</span>
      </span>
      <span className="flex-1" />
      <button
        type="button"
        onClick={onCancel}
        disabled={submitting}
        className="min-h-8 cursor-pointer rounded-lg border border-edge bg-chip px-3 py-1.5 text-ctl font-medium hover:border-ink-3 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-40"
        data-testid="sky-eval-check-cancel"
      >
        Cancel
      </button>
      <button
        type="button"
        onClick={onRun}
        onKeyDown={ignoreHeldKey}
        disabled={!canRun}
        className="min-h-8 cursor-pointer rounded-lg bg-ink px-3 py-1.5 text-ctl font-medium text-on-ink focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-40"
        data-testid="sky-eval-check-run"
      >
        {submitting ? 'Starting…' : 'Run check'}
      </button>
    </div>
  );
}

CheckFooter.propTypes = {
  estimate: PropTypes.shape({
    ratings: PropTypes.number.isRequired,
    costGbp: PropTypes.number,
    seconds: PropTypes.number,
  }).isRequired,
  submitting: PropTypes.bool.isRequired,
  canRun: PropTypes.bool.isRequired,
  onCancel: PropTypes.func.isRequired,
  onRun: PropTypes.func.isRequired,
};

/**
 * The Run a check panel: pick models, repeats per fixture and fixtures, see the estimate, start the check. The
 * check always runs on the current build (HEAD). Submitting is disabled while the request is in flight, so a
 * double click cannot start (and bill) two checks.
 *
 * @param {object} props
 * @param {object} props.overview the served overview
 * @param {string[]} props.selectableModels the models a check may name, in display order
 * @param {string[]|null} props.initialModels the models to open with, or null for the served defaults
 * @param {boolean} props.submitting true while the POST is in flight
 * @param {string|null} props.error the last submit error, or null
 * @param {(body: object) => void} props.onSubmit called with the POST body
 * @param {() => void} props.onClose closes the panel
 */
export default function RunCheckPanel({
  overview, selectableModels, initialModels, submitting, error, onSubmit, onClose,
}) {
  const { checkDefaults, fixtures, head, lanes, models: stats } = overview;
  const [selected, setSelected] = useState(initialModels ?? checkDefaults.models);
  const [runs, setRuns] = useState(checkDefaults.runsPerFixture);
  const [fixtureMode, setFixtureMode] = useState('all');
  const missed = checkDefaults.missedLastTime;
  const prodModels = useMemo(() => [...new Set(lanes.map((l) => l.model))], [lanes]);
  // Production models lead, as in the design; the rest keep the served selectable order.
  const chipModels = useMemo(() => [
    ...prodModels.filter((m) => selectableModels.includes(m)),
    ...selectableModels.filter((m) => !prodModels.includes(m)),
  ], [prodModels, selectableModels]);

  const fixtureCount = fixtureMode === 'all' ? fixtures.length : missed.length;
  const estimate = estimateCheck(selected, stats, fixtureCount, runs);
  const canRun = selected.length > 0 && fixtureCount > 0 && !submitting;

  const toggle = (model) => setSelected((prev) => (
    prev.includes(model) ? prev.filter((m) => m !== model) : [...prev, model]
  ));

  const submit = () => onSubmit({
    models: selected,
    runsPerFixture: runs,
    fixtureNames: fixtureMode === 'missed' ? missed : null,
  });

  return (
    <section className={`${CARD_CLASS}`} data-testid="sky-eval-check-panel" aria-label="Run a check">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h3 className="text-sm font-semibold">Run a check</h3>
        <span className="tabular-nums text-meta text-ink-3">results land in Runs and update every chart</span>
        <CloseButton
          label="Close Run a check"
          escape={false}
          onClick={onClose}
          disabled={submitting}
          className="ml-auto self-center"
          testId="sky-eval-check-close"
        />
      </div>

      <div className="grid grid-cols-[130px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 max-[699px]:grid-cols-[minmax(0,1fr)]">
        <RowLabel>Models</RowLabel>
        <ModelChips
          models={chipModels}
          selected={selected}
          prodModels={prodModels}
          onToggle={toggle}
          onProductionPair={() => setSelected(prodModels)}
        />

        <RowLabel>Runs per fixture</RowLabel>
        <RunsChoice runs={runs} onChange={setRuns} />

        <RowLabel>Fixtures</RowLabel>
        <FixtureChoice mode={fixtureMode} total={fixtures.length} missedCount={missed.length} onChange={setFixtureMode} />

        <RowLabel>Version</RowLabel>
        <VersionLine head={head} />
      </div>

      <ErrorBanner message={error} data-testid="sky-eval-check-error" />

      <CheckFooter estimate={estimate} submitting={submitting} canRun={canRun} onCancel={onClose} onRun={submit} />
    </section>
  );
}

RunCheckPanel.propTypes = {
  overview: PropTypes.shape({
    checkDefaults: PropTypes.shape({
      models: PropTypes.arrayOf(PropTypes.string).isRequired,
      runsPerFixture: PropTypes.number.isRequired,
      missedLastTime: PropTypes.arrayOf(PropTypes.string).isRequired,
    }).isRequired,
    fixtures: PropTypes.array.isRequired,
    head: PropTypes.object,
    lanes: PropTypes.array.isRequired,
    models: PropTypes.array.isRequired,
  }).isRequired,
  selectableModels: PropTypes.arrayOf(PropTypes.string).isRequired,
  initialModels: PropTypes.arrayOf(PropTypes.string),
  submitting: PropTypes.bool.isRequired,
  error: PropTypes.string,
  onSubmit: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
