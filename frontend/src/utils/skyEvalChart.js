/**
 * Pure helpers for Sky Eval's "Ratings within expected ranges" chart: its periods, time window, fitted vertical
 * scale, series (with the lead-in from the left edge), version-label placement, which models are shown and the
 * empty-state sentences. Display geometry over served figures only; no rating or percentage is derived here.
 */
import { formatPct, formatShortDateUk, formatDayUk, triggerLabel } from './skyEval.js';
import { parseUtcInstant } from './conversions.js';
import { modelLabel } from './modelLabels.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The periods the chart offers, in days, or all the served history. */
export const SKY_EVAL_RANGES = [30, 60, 90, 'all'];
/** About eight weekly points: the four that "Last 4 weekly" pools and the four before them. */
export const DEFAULT_SKY_EVAL_RANGE = 60;
/** The shortest span "All time" draws, in days. */
const ALL_TIME_MIN_DAYS = 30;
/** The room left before the earliest rating on "All time", in days. */
const ALL_TIME_PAD_DAYS = 2;

/**
 * The period control's buttons: long labels, and the short ones a phone has room for (the accessible name stays
 * long).
 *
 * @param {boolean} short true to show "30d" and "All" rather than "30 days" and "All time"
 * @returns {Array<{value: string, label: string, ariaLabel: string}>} the options
 */
export function skyEvalRangeOptions(short) {
  return SKY_EVAL_RANGES.map((range) => {
    const long = range === 'all' ? 'All time' : `${range} days`;
    const brief = range === 'all' ? 'All' : `${range}d`;
    return { value: String(range), label: short ? brief : long, ariaLabel: long };
  });
}

/** The chart's fixed viewBox and plot margins (the SVG scales with {@code w-full}). */
export const CHART = {
  width: 700, height: 250, left: 40, right: 12, top: 30, bottom: 22,
};

/** The vertical scale's choices: a gridline step and the widest span it is used for. */
const SCALE_STEPS = [[2, 10], [5, 20], [10, 50], [20, 100]];
/** The highest the scale's floor can be, so it is never under ten points. */
const HIGHEST_FLOOR = 90;

/** The width a version label takes, gap included, in viewBox units. */
export const LABEL_WIDTH = 28;
/** The furthest a version line's pointer target reaches to each side, in viewBox units. */
const HIT_REACH = 24;

/**
 * The x coordinate of a moment on the time axis.
 *
 * @param {number} ms epoch milliseconds
 * @param {number} startMs the left edge of the axis
 * @param {number} endMs the right edge of the axis
 * @returns {number} an x in viewBox units (not clamped)
 */
export function chartX(ms, startMs, endMs) {
  const inner = CHART.width - CHART.left - CHART.right;
  return CHART.left + ((ms - startMs) / (endMs - startMs)) * inner;
}

/**
 * The y coordinate of a pass rate on a fitted scale.
 *
 * @param {number} pct 0 to 100
 * @param {{bottom: number}} scale the scale from {@link accuracyScale}
 * @returns {number} a y in viewBox units (not clamped: the scale covers every value drawn)
 */
export function chartY(pct, scale) {
  const inner = CHART.height - CHART.top - CHART.bottom;
  return CHART.top + inner - ((pct - scale.bottom) / (100 - scale.bottom)) * inner;
}

/**
 * A vertical scale fitted to the values drawn: the top is always 100, the floor is a whole number of steps below it,
 * at or under every value and never above 90.
 *
 * @param {number[]} pcts the values to be drawn
 * @returns {{bottom: number, step: number, ticks: number[]}} the scale, ticks lowest first
 */
export function accuracyScale(pcts) {
  const min = pcts.length > 0 ? Math.min(...pcts) : 100;
  let bottom = 0;
  let step = 20;
  for (const [candidate, maxSpan] of SCALE_STEPS) {
    const floor = Math.min(HIGHEST_FLOOR, Math.floor(min / candidate) * candidate);
    if (100 - floor <= maxSpan) {
      bottom = floor;
      step = candidate;
      break;
    }
  }
  const ticks = Array.from({ length: (100 - bottom) / step + 1 }, (_, i) => bottom + i * step);
  return { bottom, step, ticks };
}

/** A session's start in epoch milliseconds, or null when it cannot be read. */
const sessionMs = (s) => parseUtcInstant(s.startedAt)?.getTime() ?? null;

/** A model's entry with a pass rate in a session, or null. */
function ratedEntry(s, model) {
  const entry = (s.byModel ?? []).find((b) => b.model === model);
  return entry && entry.inBandPct != null ? entry : null;
}

/**
 * The time axis window, ending at {@code now}: N days, or for 'all' from two days before the earliest rating, never
 * less than 30 days.
 *
 * @param {Date} now the end of the window
 * @param {number|'all'} range days, or 'all'
 * @param {Array<object>} sessions the served sessions (read only for 'all')
 * @returns {{startMs: number, endMs: number}} the window
 */
export function chartWindow(now, range, sessions = []) {
  const endMs = now.getTime();
  if (range !== 'all') return { startMs: endMs - range * MS_PER_DAY, endMs };
  let startMs = endMs - ALL_TIME_MIN_DAYS * MS_PER_DAY;
  sessions.forEach((s) => {
    const ms = sessionMs(s);
    if (ms == null || ms > endMs || !(s.byModel ?? []).some((b) => b.inBandPct != null)) return;
    startMs = Math.min(startMs, ms - ALL_TIME_PAD_DAYS * MS_PER_DAY);
  });
  return { startMs, endMs };
}

/**
 * Six evenly spaced date ticks across the window.
 *
 * @param {number} startMs the left edge
 * @param {number} endMs the right edge
 * @returns {Array<{x: number, label: string, anchor: 'start'|'middle'|'end'}>} the ticks
 */
export function timeTicks(startMs, endMs) {
  const steps = 5;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const ms = startMs + ((endMs - startMs) * i) / steps;
    let anchor = 'middle';
    if (i === 0) anchor = 'start';
    else if (i === steps) anchor = 'end';
    return { x: chartX(ms, startMs, endMs), label: formatShortDateUk(ms), anchor };
  });
}

/**
 * Pass one of the series: each model's ratings inside the window, and, when it also has an earlier one, the rate at
 * which its line crosses the left edge (interpolated between the two, so a shorter period draws the same line a
 * longer one does). A model with nothing inside the window has no series.
 *
 * @param {Array<object>} sessions the served sessions
 * @param {string[]} shown the models to draw
 * @param {number} startMs the left edge
 * @param {number} endMs the right edge
 * @returns {Array<{model: string, leadPct: number|null, points: Array<object>}>} the series in percent
 */
export function collectSeries(sessions, shown, startMs, endMs) {
  const timed = sessions
    .map((s) => ({ s, ms: sessionMs(s) }))
    .filter(({ ms }) => ms != null && ms <= endMs)
    .sort((a, b) => a.ms - b.ms);
  return shown.map((model) => {
    const points = [];
    let earlier = null;
    timed.forEach(({ s, ms }) => {
      const entry = ratedEntry(s, model);
      if (!entry) return;
      if (ms < startMs) {
        earlier = { ms, pct: entry.inBandPct };
        return;
      }
      points.push({
        ms,
        pct: entry.inBandPct,
        manual: s.trigger === 'MANUAL',
        trigger: s.trigger,
        runCount: entry.runCount,
        startedAt: s.startedAt,
        version: s.version,
      });
    });
    const first = points[0];
    let leadPct = null;
    if (earlier && first && first.ms > startMs) {
      leadPct = earlier.pct + ((first.pct - earlier.pct) * (startMs - earlier.ms)) / (first.ms - earlier.ms);
    }
    return { model, leadPct, points };
  }).filter((s) => s.points.length > 0);
}

/**
 * Every percentage the collected series will draw, lead-ins included: what the vertical scale is fitted to.
 *
 * @param {Array<{leadPct: number|null, points: Array<{pct: number}>}>} collected from {@link collectSeries}
 * @returns {number[]} the values
 */
export function drawnPcts(collected) {
  return collected.flatMap((s) => [...(s.leadPct == null ? [] : [s.leadPct]), ...s.points.map((p) => p.pct)]);
}

/**
 * Pass two: the series in viewBox coordinates, the models production runs now last so they draw on top. The lead-in is part of
 * the polyline but not of the points.
 *
 * @param {Array<object>} collected from {@link collectSeries}
 * @param {string[]} production the models production runs now, from {@link inUseModels}
 * @param {{startMs: number, endMs: number}} window the time window
 * @param {{bottom: number}} scale the vertical scale
 * @returns {Array<{model: string, production: boolean, points: Array<object>, polyline: string}>} the series
 */
export function plotSeries(collected, production, window, scale) {
  const { startMs, endMs } = window;
  return collected.map((s) => {
    const points = s.points.map((p) => ({ ...p, x: chartX(p.ms, startMs, endMs), y: chartY(p.pct, scale) }));
    const lead = s.leadPct == null ? [] : [`${CHART.left},${chartY(s.leadPct, scale)}`];
    return {
      model: s.model,
      production: production.includes(s.model),
      points,
      polyline: [...lead, ...points.map((p) => `${p.x},${p.y}`)].join(' '),
    };
  }).sort((a, b) => Number(a.production) - Number(b.production));
}

/**
 * The dashed version lines inside the window, oldest first. Each has a 4-character label only where it fits at its own
 * x (kept inside the viewBox): newest first, the lower row, else the upper row, else no label.
 *
 * @param {Array<{sha: string, shortSha: string, message: string|null, committedAt: string|null}>} versions the served versions
 * @param {number} startMs the left edge
 * @param {number} endMs the right edge
 * @returns {Array<object>} sha, shortSha, label, x, labelX (null for no label), labelY, detail and ariaLabel
 */
export function versionMarkers(versions, startMs, endMs) {
  const dated = versions
    .map((v) => ({ v, d: parseUtcInstant(v.committedAt) }))
    .filter(({ d }) => d && d.getTime() >= startMs && d.getTime() <= endMs)
    .sort((a, b) => a.d.getTime() - b.d.getTime());
  const markers = dated.map(({ v, d }) => {
    const shortSha = v.shortSha ?? v.sha ?? '';
    const day = formatDayUk(v.committedAt);
    return {
      sha: v.sha,
      shortSha,
      label: shortSha.slice(0, 4),
      x: chartX(d.getTime(), startMs, endMs),
      labelX: null,
      labelY: CHART.top - 18,
      detail: [shortSha, day, v.message].filter(Boolean).join(' · '),
      ariaLabel: `Version ${[shortSha, day, v.message].filter(Boolean).join(', ')}`,
    };
  });
  const rows = [{ y: CHART.top - 18, used: [] }, { y: CHART.top - 29, used: [] }];
  for (let i = markers.length - 1; i >= 0; i -= 1) {
    const marker = markers[i];
    const labelX = Math.min(CHART.width - LABEL_WIDTH / 2, Math.max(LABEL_WIDTH / 2, marker.x));
    const row = rows.find((r) => r.used.every((used) => Math.abs(used - labelX) >= LABEL_WIDTH));
    if (row) {
      row.used.push(labelX);
      marker.labelX = labelX;
      marker.labelY = row.y;
    }
  }
  return markers;
}

/**
 * Each version line's pointer target: halfway to its neighbours, at most 24 units a side.
 *
 * @param {Array<{x: number}>} markers the markers, oldest first
 * @returns {Array<{x: number, width: number}>} one target per marker
 */
export function versionHits(markers) {
  return markers.map((m, i) => {
    const left = i > 0 ? Math.min(HIT_REACH, (m.x - markers[i - 1].x) / 2) : HIT_REACH;
    const right = i < markers.length - 1 ? Math.min(HIT_REACH, (markers[i + 1].x - m.x) / 2) : HIT_REACH;
    return { x: m.x - left, width: left + right };
  });
}

/**
 * The models with at least one rating in any served session, in served model order: what "All" means, and the chips.
 *
 * @param {Array<object>} sessions the served sessions
 * @param {Array<{model: string}>} models the served model rows
 * @returns {string[]} model enum names
 */
export function chartModels(sessions, models) {
  return models.map((m) => m.model).filter((model) => sessions.some((s) => ratedEntry(s, model)));
}

/**
 * The models production runs now, one per lane, without repeats.
 *
 * @param {Array<{model: string}>} lanes the served lanes
 * @returns {string[]} model enum names
 */
export function inUseModels(lanes) {
  return [...new Set(lanes.map((l) => l.model).filter(Boolean))];
}

/**
 * What the "In use" quick choice shows: the models production runs now, then the model each lane's latest switch
 * replaced. Only a replaced model with no rating in any served session is left out. One rated only before the chosen
 * period stays, and is named as having no ratings; a production model with none is kept too.
 *
 * @param {Array<{model: string, previousModel: string|null}>} lanes the served lanes
 * @param {string[]} available from {@link chartModels}
 * @returns {string[]} model enum names, without repeats
 */
export function quickInUseModels(lanes, available) {
  const replaced = lanes.map((l) => l.previousModel).filter((m) => m && available.includes(m));
  return [...new Set([...inUseModels(lanes), ...replaced])];
}

/**
 * The models the chart shows for a selection.
 *
 * @param {{kind: 'all'|'inUse'|'custom', models?: string[]}} selection the reader's choice
 * @param {string[]} available from {@link chartModels}
 * @param {string[]} inUse from {@link quickInUseModels}
 * @returns {string[]} model enum names
 */
export function shownModels(selection, available, inUse) {
  if (selection.kind === 'all') return available;
  if (selection.kind === 'inUse') return inUse;
  return available.filter((m) => selection.models.includes(m));
}

/** Whether two model lists hold the same models. */
const sameSet = (a, b) => a.length === b.length && a.every((m) => b.includes(m));

/**
 * The selection after one model is shown or hidden. A result equal to "All" or "In use" is stored as that choice
 * ("All" wins when both are the same set).
 *
 * @param {{kind: string, models?: string[]}} selection the current choice
 * @param {string} model the model pressed
 * @param {string[]} available from {@link chartModels}
 * @param {string[]} inUse from {@link quickInUseModels}
 * @returns {{kind: 'all'|'inUse'|'custom', models?: string[]}} the next choice
 */
export function toggleModel(selection, model, available, inUse) {
  const current = shownModels(selection, available, inUse).filter((m) => available.includes(m));
  const next = current.includes(model) ? current.filter((m) => m !== model) : [...current, model];
  if (sameSet(next, available)) return { kind: 'all' };
  if (next.length > 0 && sameSet(next, inUse.filter((m) => available.includes(m)))) return { kind: 'inUse' };
  return { kind: 'custom', models: next };
}

/** "Opus", "Opus and Haiku 5.5" or "Opus, Haiku 5.5 and Sonnet 5.5". */
function joinNames(models) {
  const names = models.map(modelLabel);
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The plain sentence shown when something expected is not drawn, or null.
 *
 * @param {object} args
 * @param {{kind: string}} args.selection the reader's choice
 * @param {string[]} args.shown the models shown
 * @param {number|'all'} args.range the period
 * @param {string[]} args.inRange every model (shown or not) with a rating inside the window
 * @returns {string|null} the sentence
 */
export function emptyMessage({ selection, shown, range, inRange }) {
  if (selection.kind === 'custom' && shown.length === 0) return 'No models chosen.';
  const period = range === 'all' ? ' yet.' : ` in the last ${range} days.`;
  if (inRange.length === 0) return `No ratings${period}`;
  if (selection.kind === 'all') return null;
  const missing = shown.filter((m) => !inRange.includes(m));
  return missing.length > 0 ? `No ratings for ${joinNames(missing)}${period}` : null;
}

/**
 * The tooltip text of an accuracy point: model and rate, the date, trigger and run count, and the version.
 *
 * @param {string} model the model enum name
 * @param {{pct: number, trigger: string, runCount: number, startedAt: string, version: string|null}} p the point
 * @returns {string} the text
 */
export function pointTitle(model, p) {
  const runs = p.runCount > 1 ? ` · ${p.runCount} runs` : '';
  const version = p.version ? p.version.slice(0, 7) : 'unknown version';
  const when = `${formatDayUk(p.startedAt)} · ${triggerLabel(p.trigger).toLowerCase()}${runs}`;
  return `${modelLabel(model)} · ${formatPct(p.pct)}\n${when}\nversion ${version}`;
}
