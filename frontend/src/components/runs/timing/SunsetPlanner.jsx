import { useState } from 'react';
import PropTypes from 'prop-types';
import Segmented from '../../data/Segmented.jsx';
import useMeasuredWidth from '../../../hooks/useMeasuredWidth.js';
import { formatDay } from '../../../utils/travelDays.js';
import { formatClockUk, formatSeconds } from '../../../utils/runsView.js';
import {
  PLANNER_BUFFERS, PLANNER_MAX, PLANNER_MIN, PLANNER_STEP, SCHEDULER_HREF, clampOffset, formatMinutes, replayPlanner,
} from '../../../utils/runsTiming.js';

const CARD = 'rounded-xl border border-line bg-surface p-4 max-[639px]:px-3';
const VIEW_W_FALLBACK = 420;
const HEIGHT = 96;
const LEFT = 6;
const RIGHT = 6;
const TOP = 18;
const BOTTOM = 18;
const PLOT_H = HEIGHT - TOP - BOTTOM;
const DOT_R = 3.5;
/** Pixels between a dot row's top and the first dot, and the prime that scatters the dots down the strip. */
const DOT_INSET = 8;
const JITTER_PRIME = 37;
/** Room after the slowest run, and before the earliest start, in minutes. */
const PAD_AFTER = 8;
const PAD_BEFORE = 10;
const MIN_AFTER = 15;
/** The share of runs in time at or above which the result is green, and below which it is coral. */
const GOOD_SHARE = 0.9;
const BAD_SHARE = 0.75;
/** Under this many pixels apart, the Start and Needed by labels are set on either side of their lines. */
const LABEL_CLASH_PX = 60;

const BUFFER_OPTIONS = PLANNER_BUFFERS.map((minutes) => ({
  value: String(minutes), label: minutes === 0 ? 'sunset' : `${minutes}m before`,
}));

/** Which border the result box wears: green at 90% and over, coral under 75%. */
function resultTone(share) {
  if (share == null) return 'border-line';
  if (share >= GOOD_SHARE) return 'border-ok';
  if (share < BAD_SHARE) return 'border-danger';
  return 'border-line';
}

/** The slider for the start and the choice of when the answers are needed. */
function PlannerControls({ offset, onOffsetChange, buffer, onBufferChange, ready }) {
  const neededLabel = ready ? 'Answers needed by' : 'Refresh finishes by';
  return (
    <>
      <div className="mt-3 grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1">
        <label htmlFor="runs-planner-offset" className="text-ctl text-ink">Start before sunset</label>
        <output htmlFor="runs-planner-offset" className="tabular-nums text-read text-ink" data-testid="runs-planner-offset-readout">
          {formatMinutes(offset)}
        </output>
        <input
          id="runs-planner-offset"
          type="range"
          min={PLANNER_MIN}
          max={PLANNER_MAX}
          step={PLANNER_STEP}
          value={offset}
          onChange={(event) => onOffsetChange(Number(event.target.value))}
          aria-valuetext={`${formatMinutes(offset)} before sunset`}
          className="col-span-2 h-6 w-full cursor-pointer accent-on max-[639px]:h-11"
          data-testid="runs-planner-offset"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-ctl text-ink">{neededLabel}</span>
        <Segmented
          label={neededLabel}
          options={BUFFER_OPTIONS}
          value={String(buffer)}
          onChange={(value) => onBufferChange(Number(value))}
          testId="runs-planner-buffer"
        />
      </div>
    </>
  );
}

PlannerControls.propTypes = {
  offset: PropTypes.number.isRequired,
  onOffsetChange: PropTypes.func.isRequired,
  buffer: PropTypes.number.isRequired,
  onBufferChange: PropTypes.func.isRequired,
  ready: PropTypes.bool.isRequired,
};

/**
 * Where the Start and Needed by labels go. They sit on their lines; close together the left one reads leftwards and the
 * right one rightwards, so they never overprint.
 */
function plannerLabels(startX, neededX) {
  const close = Math.abs(startX - neededX) < LABEL_CLASH_PX;
  const startIsLeft = startX <= neededX;
  let startAnchor = 'middle';
  let neededAnchor = 'end';
  if (close) {
    startAnchor = startIsLeft ? 'end' : 'start';
    neededAnchor = startIsLeft ? 'start' : 'end';
  }
  const startShift = { end: -4, start: 4, middle: 0 }[startAnchor];
  const neededShift = close ? { end: -4, start: 4 }[neededAnchor] : 0;
  return { startAnchor, neededAnchor, startLabelX: startX + startShift, neededLabelX: neededX + neededShift };
}

/** An hour tick's words: "Sunset" at zero, else the signed time from it. */
function tickText(minutes) {
  if (minutes === 0) return 'Sunset';
  const sign = minutes < 0 ? '−' : '+';
  return `${sign}${formatMinutes(Math.abs(minutes))}`;
}

/** The strip: every run placed by when its answers would have landed relative to sunset. */
function PlannerStrip({ replay, offset, buffer, runs, ready, viewW }) {
  const plotW = viewW - LEFT - RIGHT;
  const longest = Math.max(0, ...replay.points.map((p) => p.offsetFromSunset));
  const lo = -Math.max(offset, replay.suggestionMinutes ?? 0) - PAD_BEFORE;
  const hi = Math.max(MIN_AFTER, longest + PAD_AFTER);
  const x = (minutes) => LEFT + ((minutes - lo) / (hi - lo)) * plotW;
  const hourTicks = [];
  for (let m = Math.ceil(lo / 60) * 60; m <= hi; m += 60) hourTicks.push(m);
  const { startAnchor, neededAnchor, startLabelX, neededLabelX } = plannerLabels(x(-offset), x(-buffer));

  return (
    <svg
      viewBox={`0 0 ${viewW} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={`Each of ${replay.total} runs placed by when its answers would be ready relative to sunset`}
      data-testid="runs-planner-svg"
    >
      <rect x={x(-buffer)} y={TOP} width={Math.max(0, x(hi) - x(-buffer))} height={PLOT_H} className="fill-danger/8" />
      <line x1={x(-offset)} x2={x(-offset)} y1={TOP - 4} y2={TOP + PLOT_H} strokeDasharray="2 3" className="stroke-ink-3" />
      <text x={startLabelX} y={TOP - 7} fontSize="10" textAnchor={startAnchor} className="fill-ink-3 tabular-nums">Start</text>
      <line x1={x(-buffer)} x2={x(-buffer)} y1={TOP - 4} y2={TOP + PLOT_H} className="stroke-on" />
      <text x={neededLabelX} y={TOP - 7} fontSize="10" textAnchor={neededAnchor} className="fill-on tabular-nums">
        {buffer === 0 ? 'Needed by sunset' : 'Needed by'}
      </text>
      <line x1={x(0)} x2={x(0)} y1={TOP - 4} y2={TOP + PLOT_H} className="stroke-sun" />
      {replay.points.map((point) => (
        <circle
          key={point.index}
          cx={x(point.offsetFromSunset)}
          cy={TOP + DOT_INSET + ((point.index * JITTER_PRIME) % Math.max(1, PLOT_H - 2 * DOT_INSET))}
          r={DOT_R}
          opacity="0.85"
          className={point.inTime ? 'fill-ok' : 'fill-transparent stroke-danger'}
          strokeWidth={point.inTime ? undefined : '1.5'}
          data-in-time={point.inTime ? 'true' : 'false'}
          data-testid="runs-planner-dot"
        >
          <title>
            {`${formatDay(runs[point.index].date)}: took ${formatSeconds(point.durationSeconds)}, ${ready ? 'ready' : 'finished'} ${formatMinutes(Math.abs(point.offsetFromSunset))} ${point.offsetFromSunset <= 0 ? 'before' : 'after'} sunset`}
          </title>
        </circle>
      ))}
      {hourTicks.map((m) => (
        <text
          key={m}
          x={x(m)}
          y={HEIGHT - 4}
          fontSize="10"
          textAnchor={m === 0 ? 'end' : 'middle'}
          className={`${m === 0 ? 'fill-sun' : 'fill-ink-3'} tabular-nums`}
        >
          {tickText(m)}
        </text>
      ))}
    </svg>
  );
}

PlannerStrip.propTypes = {
  replay: PropTypes.shape({
    points: PropTypes.array.isRequired,
    total: PropTypes.number.isRequired,
    suggestionMinutes: PropTypes.number,
  }).isRequired,
  offset: PropTypes.number.isRequired,
  buffer: PropTypes.number.isRequired,
  runs: PropTypes.array.isRequired,
  ready: PropTypes.bool.isRequired,
  viewW: PropTypes.number.isRequired,
};

/** The result box: how many would have been in time and what today's start would be. Always mounted (aria-live). */
function PlannerResult({ replay, buffer, ready }) {
  const pct = replay.share == null ? 0 : Math.round(replay.share * 100);
  const bufferText = buffer === 0 ? 'by sunset' : `${buffer} min before sunset`;
  // The words follow the measure: "answers ready" is the Ask answers; the cycle alone is when the refresh finishes.
  const verb = ready ? 'had answers ready' : 'finished';
  const gerund = ready ? 'answers' : 'finishing';
  let today = null;
  if (replay.start && replay.sunset) {
    today = (
      <>
        {' '}Today that means starting at <strong className="font-semibold">{formatClockUk(replay.start)}</strong>{' '}
        (sunset {formatClockUk(replay.sunset)})
        {replay.typical && replay.nineInTen
          ? `, with ${gerund} around ${formatClockUk(replay.typical)} typically and by ${formatClockUk(replay.nineInTen)} 9 times in 10.`
          : '.'}
      </>
    );
  }
  return (
    <p
      className={`mt-2 rounded-lg border p-3 text-ctl leading-relaxed text-ink-2 ${resultTone(replay.share)}`}
      data-testid="runs-planner-result"
      aria-live="polite"
      data-tone={resultTone(replay.share)}
    >
      {replay.total === 0 ? (
        'No runs measured in this range to replay.'
      ) : (
        <>
          <strong className="font-semibold text-ink">{replay.inTime} of {replay.total} runs</strong>{' '}
          ({pct}%) would have {verb} {bufferText}.{today}
        </>
      )}
    </p>
  );
}

PlannerResult.propTypes = {
  replay: PropTypes.shape({
    share: PropTypes.number,
    total: PropTypes.number.isRequired,
    inTime: PropTypes.number.isRequired,
    start: PropTypes.instanceOf(Date),
    sunset: PropTypes.instanceOf(Date),
    typical: PropTypes.instanceOf(Date),
    nineInTen: PropTypes.instanceOf(Date),
  }).isRequired,
  buffer: PropTypes.number.isRequired,
  ready: PropTypes.bool.isRequired,
};

/** The suggestion bar: the latest start that lands 9 in 10, with Try it, Reset and Open in Scheduler. */
function PlannerSuggestion({ suggestion = null, offset, onOffsetChange, current, served }) {
  const outside = current !== served;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-chip p-3" data-testid="runs-planner-suggestion">
      <span className="min-w-0 flex-1 text-ctl text-ink" data-testid="runs-planner-suggestion-text">
        {suggestion == null ? (
          'Not enough runs yet to suggest a start.'
        ) : (
          <>Latest start that still lands 9 in 10: <strong className="font-semibold">{formatMinutes(suggestion)} before sunset</strong></>
        )}
      </span>
      {suggestion != null && offset !== clampOffset(suggestion) && (
        <button
          type="button"
          className="btn-secondary text-xs max-[639px]:min-h-11"
          onClick={() => onOffsetChange(clampOffset(suggestion))}
          data-testid="runs-planner-try"
        >
          Try it
        </button>
      )}
      {offset !== current && (
        <button
          type="button"
          className="cursor-pointer text-xs text-ink-2 underline hover:text-ink focus-visible:outline-2 focus-visible:outline-focus max-[639px]:min-h-11"
          onClick={() => onOffsetChange(current)}
          data-testid="runs-planner-reset"
        >
          Reset to current ({formatMinutes(served)}{outside ? ', outside the slider range' : ''})
        </button>
      )}
      <a
        href={SCHEDULER_HREF}
        className="btn-primary inline-flex items-center text-xs max-[639px]:min-h-11"
        data-testid="runs-planner-scheduler"
      >
        Open in Scheduler
      </a>
    </div>
  );
}

PlannerSuggestion.propTypes = {
  suggestion: PropTypes.number,
  offset: PropTypes.number.isRequired,
  onOffsetChange: PropTypes.func.isRequired,
  current: PropTypes.number.isRequired,
  served: PropTypes.number.isRequired,
};

/**
 * The Timing view's "Plan the afternoon refresh around sunset" card (Afternoon refresh only): replays the served runs
 * with a different start. A slider sets how long before sunset the refresh starts (20 minutes to 5 hours, in fives,
 * opening on the served trigger); the buffer says how long before sunset the answers are needed (60, 30, 15 or 0
 * minutes). The strip draws each run at where its answers would have landed relative to sunset (green in time, coral
 * late), the result box says how many would have been in time and what today's start would be, and the suggestion bar
 * gives the latest start that still lands 9 in 10 with Try it, Reset and Open in Scheduler. Open in Scheduler only
 * navigates to the job's panel: it never saves anything and prefills nothing (F10).
 *
 * <p>The replay and the suggestion are the licensed derivation in {@code utils/runsTiming.js} ({@link replayPlanner}),
 * over served durations, the served p90 and median and the served sunset.
 *
 * @param {object} props
 * @param {object} props.timing the served {@code RunTimingResponse} for AFTERNOON, with a sunset trigger
 */
export default function SunsetPlanner({ timing }) {
  const served = timing.trigger.offsetMinutes;
  const current = clampOffset(served);
  const outside = current !== served;
  const ready = timing.measure === 'ready';
  const [offset, setOffset] = useState(current);
  const [buffer, setBuffer] = useState(30);
  const [widthRef, measured] = useMeasuredWidth();
  const { stats, runs } = timing;
  const replay = replayPlanner({
    runs,
    offsetMinutes: offset,
    bufferMinutes: buffer,
    p90Seconds: stats.p90Seconds,
    medianSeconds: stats.medianSeconds,
    todaySunset: timing.todaySunset,
  });

  return (
    <section className={CARD} data-testid="runs-planner">
      <h3 className="text-ctl font-semibold text-ink">Plan the afternoon refresh around sunset</h3>
      <p className="tabular-nums text-meta text-ink-2" data-testid="runs-planner-meta">
        replays the last {replay.total} runs with a different start
      </p>
      <PlannerControls offset={offset} onOffsetChange={setOffset} buffer={buffer} onBufferChange={setBuffer} ready={ready} />
      <div ref={widthRef} className="mt-2" data-testid="runs-planner-chart">
        <PlannerStrip
          replay={replay}
          offset={offset}
          buffer={buffer}
          runs={runs}
          ready={ready}
          viewW={measured > 0 ? measured : VIEW_W_FALLBACK}
        />
      </div>
      <PlannerResult replay={replay} buffer={buffer} ready={ready} />
      {outside && (
        <p className="mt-2 tabular-nums text-meta text-caution" data-testid="runs-planner-outside">
          The current trigger, {formatMinutes(served)} before sunset, is outside the slider{'’'}s range (20m to 5h); the slider starts at the nearest end.
        </p>
      )}
      <PlannerSuggestion
        suggestion={replay.suggestionMinutes}
        offset={offset}
        onOffsetChange={setOffset}
        current={current}
        served={served}
      />
    </section>
  );
}

SunsetPlanner.propTypes = {
  timing: PropTypes.shape({
    trigger: PropTypes.shape({ offsetMinutes: PropTypes.number.isRequired }).isRequired,
    measure: PropTypes.string,
    todaySunset: PropTypes.string,
    runs: PropTypes.array.isRequired,
    stats: PropTypes.object.isRequired,
  }).isRequired,
};
