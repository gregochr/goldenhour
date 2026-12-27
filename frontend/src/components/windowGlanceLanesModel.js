import { compareWarnings } from '../utils/warnings.js';
import { formatDate } from '../utils/intlFormat.js';

/** `Friday` — long weekday for a spoken form, noon UTC so no zone moves the date. */
export function longWeekday(dateStr) {
  return formatDate(new Date(`${dateStr}T12:00:00Z`), 'en-GB', { weekday: 'long', timeZone: 'UTC' });
}

/**
 * Where the tap goes, in words — the routes of {@code tapTopic} in {@code WindowFirstHeatStrip}, first match wins: the
 * Map door, else the strip's own window, else nowhere (null: the lane is plain text and its name says no destination).
 * The route and its wording read the same lane fields, so what a reader is told and what a press does cannot disagree.
 * Nothing says "Coming up" any more: a lane's almanac entry is shown here and not listed in Further ahead
 * (one-screen-plan.md D5), so there is nowhere further to go.
 */
export function destination(lane, route = null) {
  if (route === 'watched') {
    // The decorated cell opens its watched plan's window, at the best place when there is one.
    const { plan, date } = lane.watched;
    const where = plan?.best ? ` at ${plan.best.name}` : '';
    return `opens the map on ${longWeekday(date)} ${plan?.event.split(' ')[0]}${where}`;
  }
  if (lane.mapDoor) {
    return `opens the Map that ${lane.mapDoor.eventType === 'SUNSET' ? 'evening' : 'morning'}`;
  }
  if (lane.target) return 'opens that window on the map';
  return null;
}

/** The desktop's whole-lane clauses: the span, then the edges it began before or continues after. */
function wholeLaneParts(lane, first, last, multi) {
  const parts = [multi ? `${longWeekday(first)} to ${longWeekday(last)}` : longWeekday(first)];
  if (lane.startsBefore) parts.push('began earlier');
  if (lane.endsAfter) parts.push(`continues after ${longWeekday(last)}`);
  return parts;
}

/** The phone's per-day clauses, spoken relative to its own day: the day, then where the lane comes from and goes. */
function dayParts(lane, date, first, last) {
  const parts = [longWeekday(date)];
  if (date !== first) parts.push(`continues from ${longWeekday(first)}`);
  else if (lane.startsBefore) parts.push('began earlier');
  if (date !== last) parts.push(`continues to ${longWeekday(last)}`);
  else if (lane.endsAfter) parts.push(`continues after ${longWeekday(last)}`);
  return parts;
}

/**
 * The `sr-only` tail of a lane's name, opening with ", " so it reads on from the visible detail and joined with
 * ", ": the peak day, the day the detail describes (only when the lane spans more than one), the span, the edges
 * (the dotted and faded borders are otherwise the only signal, WCAG 1.3.1) and the destination.
 *
 * <p>Desktop ({@code date} null) speaks the whole lane: "Sunday to Tuesday, began earlier, continues after
 * Tuesday". The phone's per-day copy speaks relative to its own day: "Monday, continues from Sunday, continues to
 * Tuesday".
 */
export function spokenTail(lane, date, route = null, watching = false) {
  const first = lane.dates[0];
  const last = lane.dates[lane.dates.length - 1];
  const multi = lane.dates.length > 1;
  const parts = [];
  if (lane.peak) parts.push(`peak ${longWeekday(lane.peak)}`);
  if (lane.detail && multi) parts.push(`on ${longWeekday(lane.detailDate)}`);
  parts.push(...(date === null ? wholeLaneParts(lane, first, last, multi) : dayParts(lane, date, first, last)));
  if (watching) parts.push('watching');
  const where = destination(lane, route);
  if (where) parts.push(where);
  return `, ${parts.join(', ')}`;
}

/** The topic lanes to draw: all of them on the desktop, the ones covering the phone's day on a phone. */
export function shownTopicLanes(lanes, date) {
  return date !== null ? lanes.filter((lane) => lane.dates.includes(date)) : lanes;
}

/**
 * The warning lanes to draw. A phone day's read most severe first (the style guide's order), whatever grid row the
 * desktop gave them.
 */
export function shownWarningLanes(warningLanes, date) {
  return date !== null
    ? warningLanes.filter((lane) => lane.dates.includes(date))
      .sort((a, b) => compareWarnings(a.warning, b.warning))
    : warningLanes;
}

/** The watched lanes to draw: all on the desktop, the phone day's own on a phone. */
export function shownWatchedLanes(watchedLanes, date) {
  return date !== null ? watchedLanes.filter((lane) => lane.date === date) : watchedLanes;
}

/** The warning source line when it has something to say (attribution or stale), else null. */
export function activeFooter(warningFooter) {
  return warningFooter && (warningFooter.showAttribution || warningFooter.stale) ? warningFooter : null;
}

/**
 * The grid rows: the warning lanes take the top rows, then their source line, then the watched lanes, and the topic
 * lanes follow (their model rows start at 1). The source line sits in the warnings' own columns; a stale-only footer
 * (no warning shown) keeps the full width.
 */
export function laneLayout(shownWarnings, shownWatched, footer) {
  const warningRows = shownWarnings.reduce((max, lane) => Math.max(max, lane.row), 0);
  const watchedRows = shownWatched.reduce((max, lane) => Math.max(max, lane.row), 0);
  const watchedOffset = warningRows + (footer ? 1 : 0);
  const rowOffset = watchedOffset + watchedRows;
  const footerStart = shownWarnings.length > 0 ? Math.min(...shownWarnings.map((lane) => lane.startCol)) : 1;
  const footerEnd = shownWarnings.length > 0 ? Math.max(...shownWarnings.map((lane) => lane.endCol)) + 1 : -1;
  return { warningRows, watchedOffset, rowOffset, footerStart, footerEnd };
}

/** Whether a lane's edges are drawn dotted / faded; on a phone, relative to the phone's own day. */
export function laneEdges(lane, date) {
  const first = lane.dates[0];
  const last = lane.dates[lane.dates.length - 1];
  if (date !== null) {
    return { startsBefore: date !== first || lane.startsBefore, endsAfter: date === last && lane.endsAfter };
  }
  return { startsBefore: lane.startsBefore, endsAfter: lane.endsAfter };
}

/** A topic lane that carries a watched entry wears its mark and plan (never replaced: the two-question rule). */
export function isDecorated(lane, date) {
  return Boolean(lane.watched) && (date === null || lane.watched.date == null || lane.watched.date === date);
}

/** Whether the PEAK tag is drawn: the desktop always, a phone only on the peak's own day. */
export function showsPeak(lane, date) {
  return Boolean(lane.peak) && (date === null || lane.peak === date);
}

/** The span a warning lane speaks: the phone's day, else its first day or the first to last. */
export function warningSpan(lane, date) {
  const first = lane.dates[0];
  const last = lane.dates[lane.dates.length - 1];
  if (date !== null) return longWeekday(date);
  return lane.dates.length > 1 ? `${longWeekday(first)} to ${longWeekday(last)}` : longWeekday(first);
}
