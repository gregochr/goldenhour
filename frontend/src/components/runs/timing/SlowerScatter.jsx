import { useState } from 'react';
import { useIsMobile } from '../../../hooks/useIsMobile.js';
import PropTypes from 'prop-types';
import useMeasuredWidth from '../../../hooks/useMeasuredWidth.js';
import useRovingSlots from '../../../hooks/useRovingSlots.js';
import { signedPercent } from '../../../utils/runsCost.js';
import { typeStyle } from '../../../utils/runsDay.js';
import { ukDateStr } from '../../../utils/mapDates.js';
import { formatClockUk, formatSeconds } from '../../../utils/runsView.js';
import { durationAxis, rollingMedian } from '../../../utils/runsTiming.js';
import { formatDay, formatDayMonth } from '../../../utils/travelDays.js';

const CARD = 'rounded-xl border border-line bg-surface p-4 max-[639px]:px-3';
const VIEW_W_FALLBACK = 420;
const HEIGHT = 200;
const LEFT = 52;
const RIGHT = 8;
const TOP = 8;
const BOTTOM = 22;
const TOOLTIP_W = 176;
/** The hit radius of the transparent circle that carries a press on a phone. */
const HIT_R = 10;
const MS_PER_DAY = 86_400_000;
const X_TICKS = 4;
/** Headroom above the slowest dot. */
const HEADROOM = 1.05;
const PLOT_H = HEIGHT - TOP - BOTTOM;

/** The served first-half and second-half medians as a sentence, empty when either is missing. */
function trendText({ stats, type, rangeDays }) {
  const { firstHalfMedianSeconds, secondHalfMedianSeconds, changePercent } = stats;
  if (firstHalfMedianSeconds == null || secondHalfMedianSeconds == null) return '';
  const half = rangeDays / 2;
  let trend = `Median ${formatSeconds(firstHalfMedianSeconds)} in the first ${half} days, ${formatSeconds(secondHalfMedianSeconds)} in the last ${half}`;
  trend += changePercent == null ? '.' : ` (${signedPercent(changePercent)}).`;
  if (type === 'ASK_READY') trend += ' Ask ready answers scales with the number of locations it covers.';
  return trend;
}

/** The hovered run's tooltip, inside the SVG: left of the dot past 55% of the plot, clamped to the chart. */
function ScatterTooltip({ run, p90 = null, x, y, viewW }) {
  const slow = p90 != null && run.durationSeconds > p90;
  const dotX = x(Date.parse(run.startedAt));
  const left = dotX > LEFT + (viewW - LEFT - RIGHT) * 0.55;
  const rawX = left ? dotX - TOOLTIP_W - 8 : dotX + 8;
  const tx = Math.max(LEFT, Math.min(rawX, viewW - TOOLTIP_W - 2));
  const ty = Math.min(Math.max(TOP, y(run.durationSeconds) - 24), HEIGHT - BOTTOM - 58);
  return (
    <g transform={`translate(${tx} ${ty})`} pointerEvents="none" data-testid="runs-scatter-tooltip">
      <rect width={TOOLTIP_W} height="54" rx="6" className="fill-bg stroke-line" />
      <text x="10" y="16" fontSize="11" className="fill-ink font-semibold">{formatDay(run.date)} {formatClockUk(run.startedAt)}</text>
      <text x="10" y="31" fontSize="11" className="fill-ink tabular-nums">
        {formatSeconds(run.durationSeconds)}{slow ? ' · slower than 9 in 10' : ''}
      </text>
      <text x="10" y="46" fontSize="10" className="fill-ink-3">click to open the day</text>
    </g>
  );
}

ScatterTooltip.propTypes = {
  run: PropTypes.object.isRequired,
  p90: PropTypes.number,
  x: PropTypes.func.isRequired,
  y: PropTypes.func.isRequired,
  viewW: PropTypes.number.isRequired,
};

/**
 * The props of the circle a reader presses for one run: its name, its place in the roving tab stop, and what hover,
 * focus, click, Enter and Space do.
 */
function dotProps(run, { slow, roving, onOpenDay, onShow, onHide }) {
  return {
    role: 'button',
    'data-slow': slow ? 'true' : 'false',
    'aria-label': `${formatDay(run.date)} ${formatClockUk(run.startedAt)}: ${formatSeconds(run.durationSeconds)}${slow ? ', slower than 9 in 10' : ''}. Open this day.`,
    'data-slot': roving['data-slot'],
    tabIndex: roving.tabIndex,
    'data-testid': `runs-scatter-dot-${run.id}`,
    onClick: () => onOpenDay(run.date),
    onKeyDown: (event) => {
      roving.onKeyDown(event);
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onOpenDay(run.date);
      }
    },
    onFocus: () => {
      roving.onFocus();
      onShow();
    },
    onBlur: onHide,
    onMouseEnter: onShow,
    onMouseLeave: onHide,
  };
}

/** One run's dot. On a phone the 3px dot is far under a fingertip: a transparent 10px circle carries the press instead. */
function ScatterDot({ cx, cy, fill, isMobile, interactive }) {
  if (isMobile) {
    return (
      <g>
        <circle cx={cx} cy={cy} r="3" opacity="0.85" className={fill} data-slow={interactive['data-slow']} pointerEvents="none" />
        <circle cx={cx} cy={cy} r={HIT_R} className="cursor-pointer fill-transparent focus-visible:stroke-focus" {...interactive} />
      </g>
    );
  }
  return <circle cx={cx} cy={cy} r="3" opacity="0.85" className={`cursor-pointer focus-visible:stroke-focus ${fill}`} {...interactive} />;
}

ScatterDot.propTypes = {
  cx: PropTypes.number.isRequired,
  cy: PropTypes.number.isRequired,
  fill: PropTypes.string.isRequired,
  isMobile: PropTypes.bool.isRequired,
  interactive: PropTypes.object.isRequired,
};

/**
 * The scatter's SVG, {@code viewW} wide: gridlines, dots, rolling median, time labels and the tooltip, painted in that
 * order. The hover and roving-tab state live in the card, above its empty state.
 */
function ScatterPlot({ timing, viewW, now, onOpenDay, hover = null, onHover, containerRef, slotProps }) {
  const isMobile = useIsMobile();
  const { runs, stats, type, rangeDays } = timing;
  const plotW = viewW - LEFT - RIGHT;
  const t1 = now.getTime();
  const t0 = t1 - rangeDays * MS_PER_DAY;
  const x = (ms) => LEFT + Math.min(1, Math.max(0, (ms - t0) / (t1 - t0))) * plotW;
  const axis = durationAxis(Math.max(...runs.map((run) => run.durationSeconds)) * HEADROOM);
  const y = (seconds) => TOP + PLOT_H - (seconds / axis.max) * PLOT_H;
  const gridlines = Array.from({ length: Math.round(axis.max / axis.step) + 1 }, (_, i) => i * axis.step);
  const rolling = rollingMedian(runs.map((run) => run.durationSeconds));
  const p90 = stats.p90Seconds;
  const hovered = hover != null ? runs[hover] : null;

  return (
    <svg
      ref={containerRef}
      viewBox={`0 0 ${viewW} ${HEIGHT}`}
      className="h-auto w-full"
      role="group"
      aria-label={`Duration of each of ${runs.length} runs over the last ${rangeDays} days`}
      data-testid="runs-scatter-svg"
    >
      {gridlines.map((seconds) => (
        <g key={seconds}>
          <line x1={LEFT} x2={LEFT + plotW} y1={y(seconds)} y2={y(seconds)} className="stroke-line" strokeWidth="1" />
          <text x={LEFT - 6} y={y(seconds) + 3} fontSize="10" textAnchor="end" className="fill-ink-3 tabular-nums">{formatSeconds(seconds)}</text>
        </g>
      ))}
      {runs.map((run, i) => {
        const slow = p90 != null && run.durationSeconds > p90;
        return (
          <ScatterDot
            key={run.id}
            cx={x(Date.parse(run.startedAt))}
            cy={y(run.durationSeconds)}
            fill={slow ? 'fill-caution' : typeStyle(type).fill}
            isMobile={isMobile}
            interactive={dotProps(run, {
              slow, roving: slotProps(i), onOpenDay, onShow: () => onHover(i), onHide: () => onHover(null),
            })}
          />
        );
      })}
      <polyline
        fill="none"
        strokeWidth="1.5"
        className="stroke-ink"
        points={runs.map((run, i) => `${x(Date.parse(run.startedAt))},${y(rolling[i])}`).join(' ')}
        pointerEvents="none"
        data-testid="runs-scatter-rolling"
      />
      {Array.from({ length: X_TICKS + 1 }, (_, i) => {
        const ms = t0 + ((t1 - t0) * i) / X_TICKS;
        let anchor = 'middle';
        if (i === 0) anchor = 'start';
        else if (i === X_TICKS) anchor = 'end';
        return (
          <text key={ms} x={x(ms)} y={HEIGHT - 5} fontSize="10" textAnchor={anchor} className="fill-ink-3 tabular-nums">
            {formatDayMonth(ukDateStr(new Date(ms)), now)}
          </text>
        );
      })}
      {hovered && <ScatterTooltip run={hovered} p90={p90} x={x} y={y} viewW={viewW} />}
    </svg>
  );
}

ScatterPlot.propTypes = {
  timing: PropTypes.shape({
    type: PropTypes.string.isRequired,
    rangeDays: PropTypes.number.isRequired,
    runs: PropTypes.array.isRequired,
    stats: PropTypes.object.isRequired,
  }).isRequired,
  viewW: PropTypes.number.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  onOpenDay: PropTypes.func.isRequired,
  hover: PropTypes.number,
  onHover: PropTypes.func.isRequired,
  containerRef: PropTypes.shape({ current: PropTypes.instanceOf(Element) }).isRequired,
  slotProps: PropTypes.func.isRequired,
};

/**
 * The Timing view's "Is it getting slower?" card: each measured run as a dot over the range (runs above the served
 * 9-in-10 line in amber), a 7-run rolling median line, and the served first-half and second-half medians as a note.
 * A dot shows a tooltip on hover and focus; pressing it (or Enter) opens that run's day in the Day view. Hand-rolled
 * SVG sized to the card, tooltips inside it (no positioned overlay).
 *
 * <p>The rolling median is the licensed timing geometry ({@code utils/runsTiming.js}); "above 9 in 10" compares with the
 * served p90 and the half medians and their change are served.
 *
 * @param {object} props
 * @param {object} props.timing the served {@code RunTimingResponse}
 * @param {(date: string) => void} props.onOpenDay opens a day in the Day view
 * @param {Date} [props.now] the real clock: the right edge of the time axis
 */
export default function SlowerScatter({ timing, onOpenDay, now = new Date() }) {
  const [hover, setHover] = useState(null);
  const [widthRef, measured] = useMeasuredWidth();
  const { runs } = timing;
  const { containerRef, slotProps } = useRovingSlots(runs.length);
  const trend = trendText(timing);
  const heading = (
    <div>
      <h3 className="text-ctl font-semibold text-ink">Is it getting slower?</h3>
      <p className="tabular-nums text-meta text-ink-2">each dot is a run {'·'} line is the rolling median</p>
    </div>
  );
  if (runs.length === 0) {
    return (
      <section className={CARD} data-testid="runs-scatter-card">
        {heading}
        <p className="mt-4 text-ctl text-ink-2" data-testid="runs-scatter-empty">No runs measured in this range.</p>
      </section>
    );
  }

  return (
    <section className={CARD} data-testid="runs-scatter-card">
      {heading}
      <div ref={widthRef} className="mt-2" data-testid="runs-scatter-chart">
        <ScatterPlot
          timing={timing}
          viewW={measured > 0 ? measured : VIEW_W_FALLBACK}
          now={now}
          onOpenDay={onOpenDay}
          hover={hover}
          onHover={setHover}
          containerRef={containerRef}
          slotProps={slotProps}
        />
      </div>
      {trend !== '' && <p className="mt-2 text-row text-ink-2" data-testid="runs-scatter-trend">{trend}</p>}
    </section>
  );
}

SlowerScatter.propTypes = {
  timing: PropTypes.shape({
    type: PropTypes.string.isRequired,
    rangeDays: PropTypes.number.isRequired,
    runs: PropTypes.array.isRequired,
    stats: PropTypes.object.isRequired,
  }).isRequired,
  onOpenDay: PropTypes.func.isRequired,
  now: PropTypes.instanceOf(Date),
};
