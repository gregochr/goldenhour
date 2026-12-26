import { useState } from 'react';
import PropTypes from 'prop-types';
import { changeTone, formatAgo, formatDayUk, formatPct, formatPts } from '../../utils/skyEval.js';
import { CARD_CLASS, ModelName, ProdTag, VersionTag } from './parts.jsx';

const CHANGE_TEXT = { bad: 'text-danger', good: 'text-ok', neutral: '' };
const ROW_GRID =
  'grid grid-cols-[150px_64px_18px_64px_78px_minmax(0,1fr)] items-start gap-2.5 max-[759px]:grid-cols-[minmax(0,1fr)_48px_48px_64px]';

const CHIP_BASE =
  'inline-flex min-h-7 cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-full border px-[11px] py-1 tabular-nums text-meta focus-visible:outline-2';
// The focus ring is inset and `on-ink` on the pressed (light) fill, where `focus` would be 1.8:1.
const CHIP_ON = `${CHIP_BASE} border-on bg-on text-on-ink focus-visible:-outline-offset-2 focus-visible:outline-on-ink`;
const CHIP_OFF = `${CHIP_BASE} border-edge bg-chip text-ink-2 hover:border-ink-3 hover:text-ink focus-visible:outline-focus`;

/** The "rated too low / high" phrase of a mover that got worse. */
function sideText(missSide) {
  if (missSide === 'BELOW') return ' · rated too low';
  if (missSide === 'ABOVE') return ' · rated too high';
  return '';
}

/** The fixtures that moved for one model, or a line saying none did. */
function MovedFixtures({ moved }) {
  if (moved.length === 0) return <span className="text-ink-3">No fixture moved by 20 pts or more</span>;
  return moved.map((mv) => (
    <span key={mv.fixture} className="flex flex-wrap gap-2" data-testid="sky-eval-compare-moved">
      <b className={`font-medium ${mv.direction === 'WORSE' ? 'text-danger' : 'text-ok'}`}>
        {mv.direction === 'WORSE' ? 'worse' : 'better'}
      </b>
      {mv.fixture}
      <span className="text-ink-3">
        {Math.round(mv.beforePct)}% {'→'} {Math.round(mv.afterPct)}% in band
        {mv.direction === 'WORSE' ? sideText(mv.missSide) : ''}
      </span>
    </span>
  ));
}

MovedFixtures.propTypes = { moved: PropTypes.array.isRequired };

/** One model's row of the comparison; a model with no runs on the version shows dashes. */
function CompareRow({ row }) {
  return (
    <div
      className={`${ROW_GRID} border-t border-line px-1 py-[9px] text-ctl ${row.notRun ? 'text-ink-3' : ''}`}
      data-testid={`sky-eval-compare-row-${row.model}`}
    >
      <span className="flex flex-wrap items-center gap-[7px] font-medium">
        <ModelName model={row.model} />
        {row.lanes.length > 0 && <ProdTag />}
      </span>
      {row.notRun ? (
        <>
          <span className="text-right tabular-nums text-row">{'—'}</span>
          <span className="max-[759px]:hidden" />
          <span className="text-right tabular-nums text-row">{'—'}</span>
          <span />
          <span className="text-xs max-[759px]:col-span-full" data-testid="sky-eval-compare-notrun">Not run on this version</span>
        </>
      ) : (
        <>
          <span className="text-right tabular-nums text-row">{formatPct(row.beforePct)}</span>
          <span className="text-ink-3 max-[759px]:hidden">{'→'}</span>
          <span className="text-right tabular-nums text-row">{formatPct(row.afterPct)}</span>
          <span
            className={`text-right tabular-nums text-row ${CHANGE_TEXT[changeTone(row.deltaPts)]}`}
            data-testid="sky-eval-compare-change"
            data-tone={changeTone(row.deltaPts)}
          >
            {formatPts(row.deltaPts)}
          </span>
          <span className="flex flex-col gap-0.5 tabular-nums text-row text-ink-2 max-[759px]:col-span-full">
            <MovedFixtures moved={row.moved} />
          </span>
        </>
      )}
    </div>
  );
}

CompareRow.propTypes = {
  row: PropTypes.shape({
    model: PropTypes.string.isRequired,
    lanes: PropTypes.array.isRequired,
    notRun: PropTypes.bool.isRequired,
    beforePct: PropTypes.number,
    afterPct: PropTypes.number,
    deltaPts: PropTypes.number,
    moved: PropTypes.array.isRequired,
  }).isRequired,
};

/**
 * "Did a change make ratings worse?": version chips, then for the selected version each model's before and after,
 * the change in points and the fixtures that moved by 20 points or more. Served rows, formatted here.
 *
 * @param {object} props
 * @param {Array<object>} props.comparisons the served comparisons, HEAD first
 * @param {Date} props.now the moment ages are measured to
 */
export default function VersionCompare({ comparisons, now }) {
  const [picked, setPicked] = useState(null);
  const current = comparisons.find((c) => c.version.sha === picked) ?? comparisons[0] ?? null;

  return (
    <section className={CARD_CLASS} data-testid="sky-eval-compare">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h3 className="text-sm font-semibold">Did a change make ratings worse?</h3>
        <span className="tabular-nums text-meta text-ink-3">runs on a version vs the last runs before it</span>
        <span className="ml-auto flex flex-wrap gap-1.5">
          {comparisons.map((c) => (
            <button
              key={c.version.sha}
              type="button"
              aria-pressed={current?.version.sha === c.version.sha}
              onClick={() => setPicked(c.version.sha)}
              className={current?.version.sha === c.version.sha ? CHIP_ON : CHIP_OFF}
              data-testid={`sky-eval-version-chip-${c.version.shortSha}`}
            >
              {c.version.shortSha} <span className="opacity-60">{formatAgo(c.version.committedAt, now)}</span>
            </button>
          ))}
        </span>
      </div>

      {current == null ? (
        <p className="text-ctl text-ink-3" data-testid="sky-eval-compare-empty">
          No version has runs both on it and before it yet.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-2 text-ctl text-ink-2" data-testid="sky-eval-compare-version">
            <VersionTag shortSha={current.version.shortSha} />
            {current.version.message && <span>{current.version.message}</span>}
            {current.version.committedAt && (
              <span className="text-ink-3">{'·'} {formatDayUk(current.version.committedAt)}</span>
            )}
          </div>
          <div className="flex flex-col" data-testid="sky-eval-compare-rows">
            <div className={`${ROW_GRID} text-kicker font-semibold text-ink-3`}>
              <span>Model</span>
              <span className="text-right">Before</span>
              <span className="max-[759px]:hidden" />
              <span className="text-right">After</span>
              <span className="text-right">Change</span>
              <span className="max-[759px]:col-span-full">Fixtures that moved</span>
            </div>
            {current.rows.map((r) => <CompareRow key={r.model} row={r} />)}
          </div>
        </>
      )}
    </section>
  );
}

VersionCompare.propTypes = {
  comparisons: PropTypes.arrayOf(PropTypes.shape({
    version: PropTypes.shape({
      sha: PropTypes.string.isRequired,
      shortSha: PropTypes.string.isRequired,
      message: PropTypes.string,
      committedAt: PropTypes.string,
    }).isRequired,
    rows: PropTypes.array.isRequired,
  })).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
};
