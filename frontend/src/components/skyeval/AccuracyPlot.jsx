import PropTypes from 'prop-types';
import { modelColour } from '../../utils/skyEval.js';
import { CHART, chartY, pointTitle } from '../../utils/skyEvalChart.js';

/** The card's own surface, so a hollow point reads as a ring. */
const POINT_HOLLOW_FILL = 'var(--color-surface)';
const GRID_STROKE = 'color-mix(in srgb, var(--color-ink) 7%, transparent)';

/** The gridlines and their percentages. */
export function AccuracyGrid({ scale }) {
  const plotRight = CHART.width - CHART.right;
  return scale.ticks.map((v) => (
    <g key={v}>
      <line x1={CHART.left} y1={chartY(v, scale)} x2={plotRight} y2={chartY(v, scale)} style={{ stroke: GRID_STROKE }} />
      <text x={CHART.left - 6} y={chartY(v, scale) + 3} textAnchor="end" className="fill-ink-3 tabular-nums text-kicker">{v}%</text>
    </g>
  ));
}

AccuracyGrid.propTypes = { scale: PropTypes.shape({ bottom: PropTypes.number, ticks: PropTypes.array }).isRequired };

/** One line and its points per model, each in the model's colour; models in use are thicker. */
export function AccuracyLines({ series }) {
  return series.map((s) => (
    <g key={s.model} data-testid={`sky-eval-series-${s.model}`} data-production={s.production}>
      <polyline fill="none" style={{ stroke: modelColour(s.model) }} strokeWidth={s.production ? 2 : 1.25} points={s.polyline} />
      {s.points.map((p) => (
        <circle
          key={`${p.startedAt}`}
          cx={p.x}
          cy={p.y}
          r={s.production ? 3.5 : 2.5}
          style={{ fill: p.manual ? POINT_HOLLOW_FILL : modelColour(s.model), stroke: modelColour(s.model) }}
          strokeWidth="1.5"
          data-manual={p.manual}
        >
          <title>{pointTitle(s.model, p)}</title>
        </circle>
      ))}
    </g>
  ));
}

AccuracyLines.propTypes = { series: PropTypes.array.isRequired };

/** The date ticks under the plot and the key to hollow points. */
export function AccuracyAxis({ ticks }) {
  return (
    <>
      {ticks.map((t) => (
        <text key={t.x} x={t.x} y={CHART.height - 5} textAnchor={t.anchor} className="fill-ink-3 tabular-nums text-kicker">
          {t.label}
        </text>
      ))}
      <text x={CHART.width - CHART.right} y={CHART.height - CHART.bottom - 6} textAnchor="end" className="fill-ink-3 tabular-nums text-kicker">
        hollow = manual
      </text>
    </>
  );
}

AccuracyAxis.propTypes = { ticks: PropTypes.array.isRequired };
