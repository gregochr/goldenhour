import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import Segmented from '../data/Segmented.jsx';
import useRovingSlots from '../../hooks/useRovingSlots.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import {
  CHART, SKY_EVAL_RANGES, accuracyScale, chartModels, chartWindow, collectSeries, drawnPcts, emptyMessage,
  plotSeries, skyEvalRangeOptions, timeTicks, versionMarkers,
} from '../../utils/skyEvalChart.js';
import AccuracyChips from './AccuracyChips.jsx';
import { AccuracyAxis, AccuracyGrid, AccuracyLines } from './AccuracyPlot.jsx';
import AccuracyVersions from './AccuracyVersions.jsx';
import { CARD_CLASS } from './parts.jsx';

/** The series, scale, lines, ticks and empty sentence for one period and choice of models. */
function useAccuracyGeometry({ sessions, models, versions, production, shown, selection, range, now }) {
  return useMemo(() => {
    const time = chartWindow(now, range, sessions);
    const { startMs, endMs } = time;
    const collected = collectSeries(sessions, shown, startMs, endMs);
    const scale = accuracyScale(drawnPcts(collected));
    const inRange = collectSeries(sessions, [...new Set([...chartModels(sessions, models), ...shown])], startMs, endMs)
      .map((s) => s.model);
    return {
      scale,
      series: plotSeries(collected, production, time, scale),
      markers: versionMarkers(versions, startMs, endMs),
      ticks: timeTicks(startMs, endMs),
      message: emptyMessage({ selection, shown, range, inRange }),
    };
  }, [sessions, models, versions, production, shown, selection, range, now]);
}

/** Which version line is pointed at, else chosen (by focus or click); forgets one that has left the period. */
function useActiveVersion(markers) {
  const [hover, setHover] = useState(null);
  const [selected, setSelected] = useState(null);
  const inRange = (sha) => markers.some((m) => m.sha === sha);
  if (selected != null && !inRange(selected)) setSelected(null);
  if (hover != null && !inRange(hover)) setHover(null);
  const sha = hover ?? selected;
  // Choosing a line (focus or click) drops the hover, so a resting pointer cannot hide what the keyboard chose.
  const select = (next) => {
    setSelected(next);
    setHover(null);
  };
  return { active: markers.find((m) => m.sha === sha) ?? null, setHover, select };
}

/** The chosen version's commit, message and date at normal text size, two lines held so the card does not jump. */
function VersionReadout({ active, hasVersions }) {
  let text = '';
  if (active) text = active.detail;
  else if (hasVersions) text = 'Point at or tap a dashed line for its version';
  return (
    <p className="line-clamp-2 h-10 text-row leading-5 text-ink-2" data-testid="sky-eval-chart-version">
      {text}
    </p>
  );
}

VersionReadout.propTypes = { active: PropTypes.shape({ detail: PropTypes.string }), hasVersions: PropTypes.bool.isRequired };

/** The heading, what the chart draws, and the period control. */
function ChartHeader({ range, onRangeChange }) {
  const isMobile = useIsMobile();
  return (
    <div className="flex flex-wrap items-baseline gap-2.5">
      <h3 className="text-sm font-semibold">Ratings within expected ranges</h3>
      <span className="tabular-nums text-meta text-ink-3">
        % of fixture ratings within their expected range {'·'} thicker lines are what production runs now {'·'} dashed lines are new versions
      </span>
      <span className="ml-auto">
        <Segmented
          label="Period"
          options={skyEvalRangeOptions(isMobile)}
          value={String(range)}
          onChange={(value) => onRangeChange(value === 'all' ? 'all' : Number(value))}
          testId="sky-eval-chart-range"
        />
      </span>
    </div>
  );
}

const RANGE_TYPE = PropTypes.oneOf(SKY_EVAL_RANGES);

ChartHeader.propTypes = { range: RANGE_TYPE.isRequired, onRangeChange: PropTypes.func.isRequired };

/**
 * Ratings within expected ranges over time: one line per shown model, one point per session, pale blue dashed
 * version lines. Hand-rolled SVG on a fixed viewBox that scales with the card; the scales live in utils/skyEvalChart.js. The
 * vertical scale is fitted to what is shown and says so in words. Hollow points are manual runs. Point tooltips are
 * SVG titles; a version line's detail is printed under the chart when it is pointed at, focused or tapped.
 *
 * @param {object} props
 * @param {Array<object>} props.sessions the served sessions
 * @param {Array<object>} props.models the served model rows
 * @param {Array<object>} props.versions the served versions
 * @param {string[]} props.production the models production runs now (drawn thicker, on top)
 * @param {string[]} props.available the models with ratings, one chip each
 * @param {string[]} props.shown the models drawn
 * @param {{kind: string}} props.selection the reader's choice of models
 * @param {(kind: string) => void} props.onQuick picks "In use" or "All"
 * @param {(model: string) => void} props.onToggle shows or hides a model
 * @param {number|'all'} props.range the period in days, or 'all'
 * @param {(range: number|'all') => void} props.onRangeChange picks a period
 * @param {Date} props.now the right edge of the time axis
 */
export default function AccuracyChart({
  sessions, models, versions, production, available, shown, selection, onQuick, onToggle, range, onRangeChange, now,
}) {
  const { scale, series, markers, ticks, message } = useAccuracyGeometry({
    sessions, models, versions, production, shown, selection, range, now,
  });
  const { containerRef, slotProps } = useRovingSlots(markers.length);
  const { active, setHover, select } = useActiveVersion(markers);
  const span = `from ${scale.bottom}% to 100%`;
  const period = range === 'all' ? 'all time' : `last ${range} days`;

  return (
    <section className={CARD_CLASS} data-testid="sky-eval-accuracy">
      <ChartHeader range={range} onRangeChange={onRangeChange} />
      <AccuracyChips available={available} shown={shown} kind={selection.kind} onQuick={onQuick} onToggle={onToggle} />
      {message && <p className="text-row text-ink-2" data-testid="sky-eval-chart-empty">{message}</p>}
      <svg
        ref={containerRef}
        viewBox={`0 0 ${CHART.width} ${CHART.height}`}
        className="block h-auto w-full overflow-visible"
        role="group"
        aria-label={`Ratings within expected ranges over time, percent per model, ${period}, scale ${span}`}
        data-testid="sky-eval-accuracy-svg"
      >
        <AccuracyGrid scale={scale} />
        <AccuracyVersions
          markers={markers}
          active={active?.sha}
          slotProps={slotProps}
          onHover={setHover}
          onSelect={select}
        />
        <AccuracyLines series={series} />
        <AccuracyAxis ticks={ticks} />
      </svg>
      <p className="tabular-nums text-meta text-ink-3" data-testid="sky-eval-chart-scale">
        {scale.bottom > 0 && `Scale runs ${span}, not from 0%. `}Hollow points are manual runs.
      </p>
      <VersionReadout active={active} hasVersions={markers.length > 0} />
    </section>
  );
}

AccuracyChart.propTypes = {
  sessions: PropTypes.array.isRequired,
  models: PropTypes.array.isRequired,
  versions: PropTypes.array.isRequired,
  production: PropTypes.arrayOf(PropTypes.string).isRequired,
  available: PropTypes.arrayOf(PropTypes.string).isRequired,
  shown: PropTypes.arrayOf(PropTypes.string).isRequired,
  selection: PropTypes.shape({ kind: PropTypes.oneOf(['all', 'inUse', 'custom']).isRequired }).isRequired,
  onQuick: PropTypes.func.isRequired,
  onToggle: PropTypes.func.isRequired,
  range: RANGE_TYPE.isRequired,
  onRangeChange: PropTypes.func.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
};
