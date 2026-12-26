import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useIsMobile } from '../../../hooks/useIsMobile.js';
import { formatClockUk } from '../../../utils/runsView.js';
import { runStatusView } from '../../../utils/runStatus.js';
import {
  LANES, rowCostText, rowDurationText, rowStartText, stripBlock, stripFraction, stripScale, stripTicks, typeStyle,
} from '../../../utils/runsDay.js';

// The strip's drawing space. The viewBox is as wide as the card is in pixels (measured, below), so text and the 5-unit
// minimum block are real pixels; VIEW_W_FALLBACK is used before the first measure and where nothing measures (jsdom).
const VIEW_W_FALLBACK = 1000;
const PHONE_MIN_W = 720;
const GUTTER = 128;
const RIGHT_PAD = 8;
const TOP = 24;
const LANE_H = 30;
const BLOCK_H = 18;
const MIN_BLOCK_W = 5;
const AXIS_H = 22;
const VIEW_H = TOP + LANES.length * LANE_H + AXIS_H;
const TOOLTIP_W = 236;

/**
 * A block's classes, exactly one fill and one stroke (Tailwind orders same-property utilities by its stylesheet, never
 * by className order): dashed and unfilled when scheduled, an amber ring when partial, a coral one when failed, a bone
 * one when it is the open row.
 */
function blockClasses(row, selected) {
  const style = typeStyle(row.type);
  if (row.status === 'SCHEDULED') return `fill-transparent ${selected ? 'stroke-on' : style.stroke}`;
  let stroke = 'stroke-transparent';
  if (selected) stroke = 'stroke-on';
  else if (row.status === 'FAILED') stroke = 'stroke-danger';
  else if (row.status === 'PARTIAL') stroke = 'stroke-caution';
  return `${style.fill} ${stroke}`;
}

/** One block's words for its tooltip and accessible name. */
function blockLines(row) {
  const cost = rowCostText(row);
  const status = runStatusView(row.status);
  return [
    status.label !== 'Done' ? `${row.name} (${status.label})` : row.name,
    `${rowStartText(row)} · ${rowDurationText(row)}${cost !== '—' ? ` · ${cost}` : ''}`,
    row.note ?? (row.status === 'SCHEDULED' ? 'Scheduled' : ''),
  ].filter(Boolean);
}

/** A placed run, as {@code stripBlock} answers it. */
const BLOCK_SHAPE = PropTypes.shape({
  id: PropTypes.string.isRequired,
  row: PropTypes.object.isRequired,
  lane: PropTypes.number.isRequired,
  x0: PropTypes.number.isRequired,
  x1: PropTypes.number.isRequired,
});

/** Where a fraction of the day falls across a plot of this width. */
const xAt = (fraction, plotW) => GUTTER + fraction * plotW;

/** The five lanes and their labels. */
function Lanes({ plotW }) {
  return LANES.map((lane, i) => (
    <g key={lane.key}>
      <rect
        x={GUTTER}
        y={TOP + i * LANE_H}
        width={plotW}
        height={LANE_H}
        className={i % 2 === 0 ? 'fill-wash/2' : 'fill-transparent'}
      />
      <line x1={GUTTER} x2={GUTTER + plotW} y1={TOP + (i + 1) * LANE_H} y2={TOP + (i + 1) * LANE_H} className="stroke-line" strokeWidth="1" />
      <text x="0" y={TOP + i * LANE_H + LANE_H / 2 + 3.5} fontSize="10" className="fill-ink-3 tabular-nums">
        {lane.label}
      </text>
    </g>
  ));
}

Lanes.propTypes = { plotW: PropTypes.number.isRequired };

/** Night before sunrise and after sunset, then the light tint over what is still to come today. */
function Shading({ plotW, sunrise, sunset, nowFraction }) {
  const height = LANES.length * LANE_H;
  return (
    <>
      {sunrise != null && (
        <rect x={GUTTER} y={TOP} width={sunrise * plotW} height={height} className="fill-shade/28" data-testid="runs-strip-night-am" />
      )}
      {sunset != null && (
        <rect x={xAt(sunset, plotW)} y={TOP} width={(1 - sunset) * plotW} height={height} className="fill-shade/28" data-testid="runs-strip-night-pm" />
      )}
      {nowFraction != null && (
        <rect x={xAt(nowFraction, plotW)} y={TOP} width={(1 - nowFraction) * plotW} height={height} className="fill-wash/3" />
      )}
    </>
  );
}

Shading.propTypes = {
  plotW: PropTypes.number.isRequired,
  sunrise: PropTypes.number,
  sunset: PropTypes.number,
  nowFraction: PropTypes.number,
};

/** The x axis; on a narrow plot every other tick, and always the last. */
function Ticks({ plotW, scale }) {
  return stripTicks(scale).filter((tick, i, all) => plotW >= 560 || i % 2 === 0 || i === all.length - 1).map((tick) => (
    <g key={tick.ms}>
      <line x1={xAt(tick.fraction, plotW)} x2={xAt(tick.fraction, plotW)} y1={TOP} y2={TOP + LANES.length * LANE_H} className="stroke-line" strokeWidth="1" />
      <text
        x={xAt(tick.fraction, plotW)}
        y={VIEW_H - 6}
        fontSize="10"
        textAnchor={tick.fraction === 1 ? 'end' : 'middle'}
        className="fill-ink-3 tabular-nums"
      >
        {tick.label}
      </text>
    </g>
  ));
}

Ticks.propTypes = { plotW: PropTypes.number.isRequired, scale: PropTypes.object.isRequired };

/** A sun event's dashed line and its time above the plot. */
function SunLine({ x, label, lineClass, textClass }) {
  return (
    <g>
      <line x1={x} x2={x} y1={TOP} y2={TOP + LANES.length * LANE_H} strokeDasharray="3 3" className={lineClass} />
      <text x={x} y={TOP - 8} fontSize="10" textAnchor="middle" className={textClass}>
        {label}
      </text>
    </g>
  );
}

SunLine.propTypes = {
  x: PropTypes.number.isRequired,
  label: PropTypes.node.isRequired,
  lineClass: PropTypes.string.isRequired,
  textClass: PropTypes.string.isRequired,
};

/** Everything behind the runs, in paint order: lanes, shading, the axis, then sunrise, sunset and now. */
function Backdrop({ day, scale, nowMs, plotW }) {
  const sunrise = day.sunriseAt ? stripFraction(Date.parse(day.sunriseAt), scale) : null;
  const sunset = day.sunsetAt ? stripFraction(Date.parse(day.sunsetAt), scale) : null;
  const nowFraction = day.isToday && day.now ? stripFraction(nowMs, scale) : null;
  return (
    <>
      <Lanes plotW={plotW} />
      <Shading plotW={plotW} sunrise={sunrise} sunset={sunset} nowFraction={nowFraction} />
      <Ticks plotW={plotW} scale={scale} />
      {sunrise != null && (
        <SunLine x={xAt(sunrise, plotW)} label={<>Sunrise {day.sunrise}</>} lineClass="stroke-on" textClass="fill-on tabular-nums" />
      )}
      {sunset != null && (
        <SunLine x={xAt(sunset, plotW)} label={<>Sunset {day.sunset}</>} lineClass="stroke-sun" textClass="fill-sun tabular-nums" />
      )}
      {nowFraction != null && (
        <g data-testid="runs-strip-now">
          <line x1={xAt(nowFraction, plotW)} x2={xAt(nowFraction, plotW)} y1={TOP} y2={TOP + LANES.length * LANE_H} strokeWidth="1.5" className="stroke-tide" />
          <text x={xAt(nowFraction, plotW) + 4} y={TOP + 10} fontSize="10" className="fill-tide tabular-nums">
            Now {formatClockUk(day.now)}
          </text>
        </g>
      )}
    </>
  );
}

Backdrop.propTypes = {
  day: PropTypes.object.isRequired,
  scale: PropTypes.object.isRequired,
  nowMs: PropTypes.number.isRequired,
  plotW: PropTypes.number.isRequired,
};

/** One run's block: a button that shows its tooltip on hover and focus and opens its row when pressed. */
function Block({ block, plotW, selected, hovered, onHover, onSelect }) {
  const bx = xAt(block.x0, plotW);
  const width = Math.max(MIN_BLOCK_W, (block.x1 - block.x0) * plotW);
  const by = TOP + block.lane * LANE_H + (LANE_H - BLOCK_H) / 2;
  const scheduled = block.row.status === 'SCHEDULED';
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`${blockLines(block.row).join(', ')}. Show in the list.`}
      className="cursor-pointer outline-none"
      onMouseEnter={() => onHover(block.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(block.id)}
      onBlur={() => onHover(null)}
      onClick={() => onSelect(block.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(block.id);
        }
      }}
      data-testid={`runs-strip-block-${block.id}`}
      data-status={block.row.status}
    >
      <rect
        x={bx}
        y={by}
        width={width}
        height={BLOCK_H}
        rx="2"
        strokeWidth={scheduled || block.row.status === 'DONE' || block.row.status === 'RUNNING' ? 1 : 2}
        strokeDasharray={scheduled ? '3 2' : undefined}
        className={blockClasses(block.row, selected)}
      />
      {hovered && (
        <rect
          x={bx - 2}
          y={by - 2}
          width={width + 4}
          height={BLOCK_H + 4}
          rx="3"
          strokeWidth="1"
          pointerEvents="none"
          className="fill-none stroke-ink"
        />
      )}
    </g>
  );
}

Block.propTypes = {
  block: BLOCK_SHAPE.isRequired,
  plotW: PropTypes.number.isRequired,
  selected: PropTypes.bool.isRequired,
  hovered: PropTypes.bool.isRequired,
  onHover: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
};

/** The hovered or focused block's words, drawn inside the SVG beside it: left of a late block, right of any other. */
function Tooltip({ block, plotW }) {
  const lines = blockLines(block.row);
  const left = block.x0 > 0.6;
  const tx = left ? xAt(block.x0, plotW) - TOOLTIP_W - 6 : xAt(block.x1, plotW) + 6;
  const ty = Math.min(TOP + block.lane * LANE_H, VIEW_H - AXIS_H - lines.length * 15 - 12);
  return (
    <g transform={`translate(${tx} ${ty})`} pointerEvents="none" data-testid="runs-strip-tooltip">
      <rect width={TOOLTIP_W} height={lines.length * 15 + 12} rx="6" className="fill-bg stroke-line" />
      {lines.map((line, i) => (
        <text
          key={line}
          x="10"
          y={20 + i * 15}
          fontSize="11"
          className={i === 0 ? 'fill-ink font-semibold' : 'fill-ink-2 tabular-nums'}
        >
          {line.length > 34 ? `${line.slice(0, 33)}…` : line}
        </text>
      ))}
    </g>
  );
}

Tooltip.propTypes = {
  block: BLOCK_SHAPE.isRequired,
  plotW: PropTypes.number.isRequired,
};

/**
 * The Day view's 24-hour strip (the handoff's "Day strip"): a hand-rolled SVG with a {@code viewBox}, five lanes
 * (Cycles, Ask ready answers, Daily briefing, Sky eval, Other jobs), the served day from midnight to midnight (a 23-
 * or 25-hour day stretches the axis, B10), night shaded either side of the served sunrise and sunset, and on today a
 * "Now" line with the part still to come lightly tinted. Each run is a block at its start, as wide as its duration
 * (never under 5 units); a scheduled one is a dashed outline, a partial one has an amber ring and a failed one a coral
 * ring. A block shows a tooltip on hover and focus, and pressing it opens that row in the list below. Tooltips live
 * inside the SVG, so there is no positioned overlay (no inline style).
 *
 * <p>On a phone the chart keeps a readable width and scrolls horizontally inside its card.
 *
 * @param {object} props
 * @param {object} props.day the served {@code RunDayResponse}
 * @param {string|null} [props.selectedId] the open row's id
 * @param {(id: string) => void} props.onSelect called with a row id when its block is pressed
 */
export default function DayStrip({ day, selectedId = null, onSelect }) {
  const isMobile = useIsMobile();
  const [hover, setHover] = useState(null);
  const scrollRef = useRef(null);
  const [measured, setMeasured] = useState(0);
  // The card's pixel width, so the viewBox is 1:1 with the screen and fontSize 10-11 stays 10-11px.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setMeasured(Math.floor(entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  let viewW = measured > 0 ? measured : VIEW_W_FALLBACK;
  if (isMobile) viewW = Math.max(viewW, PHONE_MIN_W);
  const PLOT_W = viewW - GUTTER - RIGHT_PAD;
  const scale = stripScale(day);
  const nowMs = day.now ? Date.parse(day.now) : scale.end;
  const blocks = day.runs.map((row) => stripBlock(row, scale, nowMs)).filter(Boolean);
  const hovered = blocks.find((block) => block.id === hover) ?? null;
  const title = day.isToday ? 'Today so far, and what’s still to come' : 'The day at a glance';

  return (
    <section className="rounded-xl border border-line bg-surface p-4 max-[639px]:px-3" data-testid="runs-strip">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-ctl font-semibold text-ink" data-testid="runs-strip-title">{title}</h3>
        <span className="tabular-nums text-meta text-ink-2" data-testid="runs-strip-meta">
          sunrise {day.sunrise} {'·'} sunset {day.sunset}
        </span>
      </div>
      <div
        ref={scrollRef}
        className={isMobile ? 'overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus' : ''}
        {...(isMobile ? { tabIndex: 0, role: 'region', 'aria-label': 'Runs timeline, scrolls sideways' } : {})}
        data-testid="runs-strip-scroll"
      >
        <svg
          viewBox={`0 0 ${viewW} ${VIEW_H}`}
          className={`h-auto ${isMobile ? 'min-w-[720px]' : 'w-full'}`}
          width={isMobile ? viewW : undefined}
          role="group"
          aria-label={`${title}. ${day.runs.length} runs.`}
          data-testid="runs-strip-svg"
        >
          <Backdrop day={day} scale={scale} nowMs={nowMs} plotW={PLOT_W} />
          {/* The runs. */}
          {blocks.map((block) => (
            <Block
              key={block.id}
              block={block}
              plotW={PLOT_W}
              selected={block.id === selectedId}
              hovered={hover === block.id}
              onHover={setHover}
              onSelect={onSelect}
            />
          ))}
          {hovered && <Tooltip block={hovered} plotW={PLOT_W} />}
        </svg>
      </div>
    </section>
  );
}

DayStrip.propTypes = {
  day: PropTypes.object.isRequired,
  selectedId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
};
