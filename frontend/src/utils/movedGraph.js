/**
 * Where "How it's changed" draws things (docs/engineering/forecast-moved-plan.md §4), in pixels, for a plot of a measured
 * width and a text scale. Pure: time runs left to right in proportion, the rows are 5★ to 1★, gaps sit on a lane under
 * them, and points that would touch are nudged apart in order.
 */
import { parseUtcInstant, formatInstantUk } from './conversions.js';
import { DAY_MS, onDay } from './dayWords.js';
import { ukDateStr } from './mapDates.js';
import { shortDow } from './locationSheet.js';

/** The vertical distance between two star rows, at a text scale of 1. */
export const ROW_GAP = 12;
/** The drop from the 1★ row to the lane for points with no star, and the room below the plot. */
const LANE_DROP = 16;
const BELOW = 22;

/** The instant UK midnight begins the date {@code dateStr}. */
function ukMidnight(dateStr) {
  const utc = Date.parse(`${dateStr}T00:00:00Z`);
  const hour = Number(formatInstantUk(new Date(utc), { hour: '2-digit', hourCycle: 'h23' }));
  return utc - hour * 60 * 60 * 1000;
}

/** Every UK midnight inside the span, with the short weekday of the day it starts. */
function midnights(from, to) {
  const found = [];
  let day = ukDateStr(new Date(from));
  for (let i = 0; i < 8; i += 1) {
    day = new Date(Date.parse(`${day}T12:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
    const at = ukMidnight(day);
    if (at > to) break;
    if (at > from) found.push({ at, label: shortDow(day) });
  }
  return found;
}

/** Spreads x positions so neighbours never touch, keeping their order and staying inside {@code max}. */
export function nudge(xs, radii, gap, max) {
  const out = [...xs];
  for (let i = 1; i < out.length; i += 1) out[i] = Math.max(out[i], out[i - 1] + radii[i - 1] + radii[i] + gap);
  if (out.length > 0) out[out.length - 1] = Math.min(out[out.length - 1], max);
  for (let i = out.length - 2; i >= 0; i -= 1) out[i] = Math.min(out[i], out[i + 1] - radii[i + 1] - radii[i] - gap);
  return out;
}

/**
 * The share of their size the points and the gaps between them keep so that all of them fit in {@code span}, first centre
 * to last: 1 where they already do.
 */
function fitShare(radii, gap, span) {
  const needed = radii.slice(1).reduce((sum, r, i) => sum + radii[i] + r + gap, 0);
  return needed > span ? span / needed : 1;
}

/** The sizes that follow the text: gutter for the row labels, room at the right for "now" or the event's name. */
function frame(width, scale, past) {
  const left = 28 * scale;
  const right = (past ? 46 : 32) * scale;
  return { left, right: Math.max(left + 1, width - right), top: (past ? 18 : 8) * scale };
}

/** The star row's y. */
function rowY(stars, top, scale) {
  return top + (5 - stars) * ROW_GAP * scale;
}

/** The steps between consecutive rated points: the old star holds until the next one. No step crosses a gap. */
function steps(dots) {
  const paths = [];
  for (let i = 1; i < dots.length; i += 1) {
    const from = dots[i - 1];
    const to = dots[i];
    if (from.state === 'RATED' && to.state === 'RATED') paths.push(`M ${from.x} ${from.y} H ${to.x} V ${to.y}`);
  }
  return paths;
}

/** The weekday labels, none closer than {@code minGap} to the one before. */
function spaced(labels, minGap) {
  const kept = [];
  for (const label of labels) {
    if (kept.length === 0 || label.x - kept.at(-1).x >= minGap) kept.push(label);
  }
  return kept;
}

/**
 * The graph's geometry.
 *
 * @param {object} args
 * @param {Array<{at: string, state: string, stars: ?number}>} args.points oldest first, two or more
 * @param {number} args.width the plot's measured width
 * @param {number} args.scale the text size over the base size
 * @param {boolean} [args.past] the window has passed, so no dot is "now"
 * @param {?string} [args.eventAt] a past window's event instant, where one is stored
 * @param {?number} [args.mine] the reader's rating of it
 * @returns {object} rows, dots, steps, lines, labels and the event marks, with the total height
 */
export function graphLayout({
  points, width, scale, past = false, eventAt = null, mine = null,
}) {
  const { left, right, top } = frame(width, scale, past);
  const times = points.map((p) => parseUtcInstant(p.at).getTime());
  const start = times[0];
  const event = past && eventAt != null ? parseUtcInstant(eventAt).getTime() : null;
  const end = Math.max(times.at(-1), event ?? times.at(-1));
  const xOf = (t) => (end === start ? right : left + ((t - start) / (end - start)) * (right - left));
  const lane = rowY(1, top, scale) + LANE_DROP * scale;
  const hasGap = points.some((p) => p.state !== 'RATED');
  const radii = points.map((p, i) => (i === points.length - 1 && !past ? 6 : 4) * scale);
  // The reader's ◆ takes part in the nudge, so a forecast made just before the event cannot cover it.
  const marked = event != null && mine != null;
  const marks = marked ? [...radii, 5 * scale] : radii;
  const max = marked ? xOf(event) : right;
  // More points than the plot holds at full size are all drawn smaller, rather than pushed over the row labels.
  const share = fitShare(marks, scale, max - left);
  const xs = nudge(
    marked ? [...times.map(xOf), xOf(event)] : times.map(xOf), marks.map((r) => r * share), scale * share, max,
  );
  const dots = points.map((p, i) => ({
    state: p.state,
    x: xs[i],
    y: p.state === 'RATED' ? rowY(p.stars, top, scale) : lane,
    r: radii[i] * share,
    now: !past && i === points.length - 1,
  }));
  const floor = hasGap ? lane : rowY(1, top, scale);
  const days = midnights(start, end).map((m) => ({ x: xOf(m.at), label: m.label }));
  return {
    height: floor + BELOW * scale,
    labelY: floor + 18 * scale,
    top,
    bottom: floor + 6 * scale,
    left,
    right,
    rows: [5, 4, 3, 2, 1].map((stars) => ({ stars, y: rowY(stars, top, scale) })),
    dots,
    steps: steps(dots),
    days,
    dayLabels: spaced(days, 30 * scale),
    eventX: event != null ? xOf(event) : null,
    mine: marked ? { x: xOf(event), y: rowY(mine, top, scale), r: 5 * scale * share } : null,
  };
}

/** One point as the graph's name says it. */
function pointWords(point, now) {
  const when = `${onDay(point.at, now)} at ${formatInstantUk(point.at, { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  if (point.state === 'RATED') return `${point.stars}★ ${when}`;
  return `${point.state === 'NOT_RATED' ? 'not rated' : 'ruled out by the weather'} ${when}`;
}

/** The graph's accessible name: every point in words, and the reader's own rating. */
export function graphName(history, { now, mine = null }) {
  const gave = mine != null ? ` You gave it ${mine}★.` : '';
  return `Rating at each forecast: ${history.points.map((p) => pointWords(p, now)).join(', ')}.${gave}`;
}
