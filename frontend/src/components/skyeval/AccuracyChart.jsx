import { useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { modelLabel } from '../../utils/modelLabels.js';
import {
  CHART, Y_TICKS, buildAccuracySeries, chartWindow, chartY, modelColour, pointTitle, timeTicks, versionMarkers,
} from '../../utils/skyEval.js';
import { CARD_CLASS, Swatch } from './parts.jsx';

const NEUTRAL_STROKE = 'color-mix(in srgb, var(--color-ink) 30%, transparent)';
/** The card's own surface, so a hollow point reads as a ring. */
const POINT_HOLLOW_FILL = 'var(--color-surface)';

const CHIP_BASE =
  'inline-flex min-h-7 cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-full border px-[11px] py-1 tabular-nums text-meta focus-visible:outline-2';
// The focus ring is inset and `on-ink` on the pressed (light) fill, where `focus` would be 1.8:1.
const CHIP_ON = `${CHIP_BASE} border-on bg-on text-on-ink focus-visible:-outline-offset-2 focus-visible:outline-on-ink`;
const CHIP_OFF = `${CHIP_BASE} border-edge bg-chip text-ink-2 hover:border-ink-3 hover:text-ink focus-visible:outline-focus`;

/**
 * Accuracy over time: one line per model, one point per session, gold dashed version lines. Hand-rolled SVG on a
 * fixed viewBox that scales with the card; the scales live in utils/skyEval.js. Production models are drawn in
 * colour at 2px, others grey at 1px and 60%; the chips are a multi-select, and the chosen models replace that
 * emphasis (several can be chosen to compare them, each in its own colour; Clear restores the default). Hollow points are manual
 * runs. Tooltips are SVG titles; the same facts are in the Runs tab and the version comparison.
 *
 * @param {object} props
 * @param {Array<object>} props.sessions the served sessions
 * @param {Array<object>} props.models the served model rows
 * @param {Array<object>} props.versions the served versions
 * @param {string[]} props.highlighted the chosen models
 * @param {(model: string) => void} props.onToggle adds the model to the selection, or removes it
 * @param {() => void} props.onClear empties the selection
 * @param {Date} props.now the right edge of the time axis
 */
export default function AccuracyChart({ sessions, models, versions, highlighted, onToggle, onClear, now }) {
  const { startMs, endMs } = useMemo(() => chartWindow(now), [now]);
  const series = useMemo(
    () => buildAccuracySeries(sessions, models, highlighted, startMs, endMs),
    [sessions, models, highlighted, startMs, endMs],
  );
  const markers = useMemo(() => versionMarkers(versions, startMs, endMs), [versions, startMs, endMs]);
  const ticks = useMemo(() => timeTicks(startMs, endMs), [startMs, endMs]);
  const groupRef = useRef(null);
  // The Clear chip unmounts when pressed, so hand keyboard focus to the first chip rather than letting it drop.
  const clearAndRefocus = () => {
    onClear();
    groupRef.current?.querySelector('button')?.focus();
  };
  const plotRight = CHART.width - CHART.right;
  const plotBottom = CHART.height - CHART.bottom;
  const chipModels = models.filter((m) => sessions.some((s) => (s.byModel ?? []).some((b) => b.model === m.model)));

  return (
    <section className={CARD_CLASS} data-testid="sky-eval-accuracy">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h3 className="text-sm font-semibold">Ratings within expected ranges</h3>
        <span className="tabular-nums text-meta text-ink-3">
          % of fixture ratings within their expected range {'·'} production models in colour {'·'} gold lines are new versions
        </span>
      </div>
      <div ref={groupRef} className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Compare models">
        {chipModels.map((m) => (
          <button
            key={m.model}
            type="button"
            aria-pressed={highlighted.includes(m.model)}
            onClick={() => onToggle(m.model)}
            className={highlighted.includes(m.model) ? CHIP_ON : CHIP_OFF}
            data-testid={`sky-eval-chart-chip-${m.model}`}
          >
            <Swatch model={m.model} />
            {modelLabel(m.model)}
          </button>
        ))}
        {highlighted.length > 0 && (
          <button
            type="button"
            onClick={clearAndRefocus}
            className={CHIP_OFF}
            aria-label="Clear model selection"
            data-testid="sky-eval-chart-clear"
          >
            Clear
          </button>
        )}
      </div>
      <svg
        viewBox={`0 0 ${CHART.width} ${CHART.height}`}
        className="block h-auto w-full overflow-visible"
        role="img"
        aria-label="Ratings within expected ranges over time, percent per model"
        data-testid="sky-eval-accuracy-svg"
      >
        {Y_TICKS.map((v) => (
          <g key={v}>
            <line x1={CHART.left} y1={chartY(v)} x2={plotRight} y2={chartY(v)} style={{ stroke: 'color-mix(in srgb, var(--color-ink) 7%, transparent)' }} />
            <text x={CHART.left - 6} y={chartY(v) + 3} textAnchor="end" className="fill-ink-3 tabular-nums text-kicker">{v}%</text>
          </g>
        ))}
        {markers.map((mk) => (
          <g key={mk.sha} data-testid="sky-eval-version-line">
            <line
              x1={mk.x} y1={CHART.top - 14} x2={mk.x} y2={plotBottom}
              style={{ stroke: 'color-mix(in srgb, var(--color-close-to-home-light) 35%, transparent)' }} strokeDasharray="2 3"
            />
            <text x={mk.x} y={mk.labelY} textAnchor="middle" className="fill-skyeval-version tabular-nums text-kicker">
              <title>{mk.title}</title>
              {mk.label}
            </text>
          </g>
        ))}
        {series.map((s) => (
          <g key={s.model} data-testid={`sky-eval-series-${s.model}`} data-emphasised={s.emphasised}>
            <polyline
              fill="none"
              style={{ stroke: s.emphasised ? modelColour(s.model) : NEUTRAL_STROKE }}
              strokeWidth={s.emphasised ? 2 : 1}
              opacity={s.emphasised ? 1 : 0.6}
              points={s.polyline}
            />
            {s.points.map((p) => (
              <circle
                key={`${p.startedAt}`}
                cx={p.x}
                cy={p.y}
                r={s.emphasised ? 3.5 : 2.5}
                style={{
                  fill: p.manual ? POINT_HOLLOW_FILL : (s.emphasised ? modelColour(s.model) : NEUTRAL_STROKE),
                  stroke: s.emphasised ? modelColour(s.model) : NEUTRAL_STROKE,
                }}
                strokeWidth="1.5"
                data-manual={p.manual}
              >
                <title>{pointTitle(s.model, p)}</title>
              </circle>
            ))}
          </g>
        ))}
        {ticks.map((t) => (
          <text key={t.x} x={t.x} y={CHART.height - 5} textAnchor={t.anchor} className="fill-ink-3 tabular-nums text-kicker">
            {t.label}
          </text>
        ))}
        <text x={plotRight} y={plotBottom - 6} textAnchor="end" className="fill-ink-3 tabular-nums text-kicker">
          hollow = manual
        </text>
      </svg>
    </section>
  );
}

AccuracyChart.propTypes = {
  sessions: PropTypes.array.isRequired,
  models: PropTypes.array.isRequired,
  versions: PropTypes.array.isRequired,
  highlighted: PropTypes.arrayOf(PropTypes.string).isRequired,
  onToggle: PropTypes.func.isRequired,
  onClear: PropTypes.func.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
};
