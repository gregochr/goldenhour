import { compareWarnings } from '../utils/warnings.js';
import { assignRows } from '../utils/fourDayTiles.js';
import { formatDate } from '../utils/intlFormat.js';

/** `Friday` — long weekday for a spoken form, noon UTC so no zone moves the date. */
export function longWeekday(dateStr) {
  return formatDate(new Date(`${dateStr}T12:00:00Z`), 'en-GB', { weekday: 'long', timeZone: 'UTC' });
}

/**
 * Where the tap goes, in words — the routes of {@code tapTopic} in {@code WindowFirstHeatStrip}, first match wins: the
 * night door, the Map door, else the strip's own window, else nowhere (null: the lane is plain text and its name says no destination).
 * The route and its wording read the same lane fields, so what a reader is told and what a press does cannot disagree.
 * Nothing says "Coming up" any more: a lane's press never goes to Further ahead, though its almanac entry has its row
 * there too.
 */
export function destination(lane, route = null) {
  if (route === 'watched') {
    // The decorated cell opens its watched plan's window, at the best place when there is one.
    const { plan, date } = lane.watched;
    const where = plan?.best ? ` at ${plan.best.name}` : '';
    return `opens the map on ${longWeekday(date)} ${plan?.event.split(' ')[0]}${where}`;
  }
  if (lane.nightDoor) return 'opens the Map that night';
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
  // A family lane is named for the family, so its members are said here when there is more than one.
  if (lane.memberNames?.length > 1) parts.push(`includes ${lane.memberNames.join(', ')}`);
  if (lane.peak) parts.push(`peak ${longWeekday(lane.peak)}`);
  // Also where the detail describes a day this lane is not drawn on (a run broken by a full day).
  if (lane.detail && (multi || (lane.detailDate && !lane.dates.includes(lane.detailDate)))) {
    parts.push(`on ${longWeekday(lane.detailDate)}`);
  }
  parts.push(...(date === null ? wholeLaneParts(lane, first, last, multi) : dayParts(lane, date, first, last)));
  if (watching) parts.push('watching');
  const where = destination(lane, route);
  if (where) parts.push(where);
  return `, ${parts.join(', ')}`;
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

/** The warning source line when it has something to say (attribution or stale), else null. */
export function activeFooter(warningFooter) {
  return warningFooter && (warningFooter.showAttribution || warningFooter.stale) ? warningFooter : null;
}

/** The most topic lanes a day shows before "+N more": in its own block, and in the night's. */
export const TOPIC_CAPS = Object.freeze({ day: 3, night: 2 });

/** The key the shell remembers an opened block by: the day and the block. */
export function blockKey(date, block) {
  return `${date}:${block}`;
}

/**
 * The cap (at most three topic lanes a day, two a night). <b>Each day caps itself</b>, taking the lanes that cover it in
 * served order, so a day never loses a lane because another day is full; a lane wearing the reader's watched mark is never
 * counted and never hidden. Opening a day shows every lane that covers it and changes no other day.
 *
 * @param {Array<object>} lanes the block's topic lanes, in served order
 * @param {Array<string>} columns the dates of the columns being drawn (one for a phone day)
 * @param {Set<string>} openDays the dates whose block the reader has opened
 * @param {number} [cap] the most lanes a day shows closed
 * @returns {{shown: Array<{lane: object, days: Set<string>}>,
 *          more: Array<{date: string, col: number, hidden: number, open: boolean}>}} each lane some drawn day shows, with
 *          those days, and each day's button: how many lanes it still hides, or that it is open
 */
export function cappedLanes(lanes, columns, openDays, cap = TOPIC_CAPS.day) {
  const showing = new Map(lanes.map((lane) => [lane, new Set()]));
  const more = columns.flatMap((date, index) => {
    const open = openDays.has(date);
    let counted = 0;
    let over = 0;
    for (const lane of lanes.filter((item) => item.dates.includes(date))) {
      const fits = Boolean(lane.watched) || counted < cap;
      if (fits && !lane.watched) counted += 1;
      if (!fits) over += 1;
      if (fits || open) showing.get(lane).add(date);
    }
    return over > 0 ? [{ date, col: index + 1, hidden: open ? 0 : over, open }] : [];
  });
  const shown = lanes.map((lane) => ({ lane, days: showing.get(lane) })).filter(({ days }) => days.size > 0);
  return { shown, more };
}

/**
 * A run cut to the days that show it: one lane per stretch of consecutive showing columns, so a day that hides it breaks
 * it in two. Each stretch speaks and draws its own days, and keeps the edge wherever the run goes on beyond it.
 */
function segments(lane, columns, days) {
  const stretches = [];
  let open = null;
  columns.forEach((date, index) => {
    if (!days.has(date)) {
      open = null;
      return;
    }
    if (open === null) {
      open = [];
      stretches.push(open);
    }
    open.push({ date, col: index + 1 });
  });
  return stretches.map((stretch) => {
    const first = stretch[0];
    const last = stretch[stretch.length - 1];
    return {
      ...lane,
      key: `${lane.key}/${first.date}`,
      dates: stretch.map((item) => item.date),
      startCol: first.col,
      endCol: last.col,
      startsBefore: lane.startsBefore || first.date !== lane.dates[0],
      endsAfter: lane.endsAfter || last.date !== lane.dates[lane.dates.length - 1],
    };
  });
}

/** The first and last drawn column a lane's days fall on. */
function columnsOf(lane, columns) {
  const covered = columns.flatMap((date, index) => (lane.dates.includes(date) ? [index + 1] : []));
  return { startCol: covered[0], endCol: covered[covered.length - 1] };
}

/** A lane on the one column a phone day draws; it keeps the whole run's days, which its own copy speaks from. */
function onPhoneDay(lane) {
  return { ...lane, startCol: 1, endCol: 1 };
}

/**
 * The Yellow warning lanes as the day block places them. The desktop keeps the rows and columns the lanes were built
 * with; a phone stacks its day's lanes in one column, most severe first, keeping each run's whole {@code dates}.
 */
function warningPlaces(warnings, columns, phone) {
  if (phone) {
    return shownWarningLanes(warnings, columns[0])
      .map((lane, index) => ({ ...onPhoneDay(lane), row: index + 1, warn: true }));
  }
  return warnings.map((lane) => ({ ...lane, warn: true }));
}

/** The cells nothing else may take: every one at or above a warning's row, in the columns that warning covers. */
function cellsAtOrAbove(warnings) {
  const rows = Array.from({ length: warnings.reduce((max, lane) => Math.max(max, lane.row), 0) }, () => new Set());
  for (const lane of warnings) {
    for (let row = 0; row < lane.row; row += 1) {
      for (let c = lane.startCol; c <= lane.endCol; c += 1) rows[row].add(c);
    }
  }
  return rows;
}

/** One block's lanes on their rows, warnings first, in DOM order (row, then column). */
function placeBlock(warnings, rest) {
  const placed = assignRows(rest, cellsAtOrAbove(warnings));
  return [...warnings, ...placed].sort((a, b) => a.row - b.row || a.startCol - b.startCol);
}

/** Which of these lanes carries the credit: the last one, by row and then column. */
export function creditLaneKey(lanes) {
  if (lanes.length === 0) return null;
  return lanes.reduce((last, lane) => (lane.row > last.row || (lane.row === last.row && lane.startCol > last.startCol)
    ? lane : last)).key;
}

/**
 * A day's Yellow warnings, topic lanes and the reader's watched lanes, as the two blocks This week draws after its
 * cards: split into the day's and the night's, the topics capped, and only then assigned rows. Warnings belong to the
 * day's block, take the first rows and are never counted by the cap. The desktop passes every column; a phone passes
 * its one day.
 *
 * @param {object} inputs
 * @param {Array<object>} inputs.lanes the topic lanes, uncapped, in served order
 * @param {Array<object>} inputs.watched the watched dates' own lanes, which join the day's block
 * @param {Array<object>} [inputs.warnings] the Yellow warning lanes, which lead the day's block
 * @param {Array<string>} inputs.columns the dates of the columns being drawn
 * @param {Set<string>} inputs.openKeys the `date:block` keys the reader has opened
 * @param {boolean} [inputs.phone] true for a phone day's cell
 * @returns {Array<{block: string, lanes: Array<object>, labels: Array<{date: string, col: number}>,
 *          more: Array<object>}>} the blocks that have something to draw, day first
 */
export function layoutBlocks({
  lanes, watched, warnings = [], columns, openKeys, phone = false,
}) {
  const onShow = (lane) => lane.dates.some((date) => columns.includes(date));
  return ['day', 'night'].flatMap((block) => {
    const own = lanes.filter((lane) => onShow(lane) && (lane.night ? 'night' : 'day') === block);
    const mine = block === 'day' ? watched.filter(onShow) : [];
    const warned = block === 'day' ? warningPlaces(warnings.filter(onShow), columns, phone) : [];
    if (own.length === 0 && mine.length === 0 && warned.length === 0) return [];
    const openDays = new Set(columns.filter((date) => openKeys.has(blockKey(date, block))));
    const { shown, more } = cappedLanes(own, columns, openDays, TOPIC_CAPS[block]);
    const placed = placeBlock(warned, [
      // A watched date is one day, so it is its own column.
      ...mine.map((lane) => ({ ...lane, ...columnsOf(lane, columns), mine: true })),
      ...shown.flatMap(({ lane, days }) => (phone ? [onPhoneDay(lane)] : segments(lane, columns, days))),
    ]);
    const all = [...own, ...mine, ...warned];
    const labels = columns.flatMap((date, index) => (
      all.some((lane) => lane.dates.includes(date)) ? [{ date, col: index + 1 }] : []));
    return [{ block, lanes: placed, labels, more }];
  });
}

/** Whether a lane (or night run) covers this column. */
const covers = (lane, col) => lane.startCol <= col && col <= lane.endCol;

/** The last of these rows, else 0. */
const lastOf = (rows) => rows.reduce((max, row) => Math.max(max, row), 0);

/**
 * The day block on the desktop's physical rows: the labels are row 1 and block row r is row 1 + r plus one for each warned
 * row above it, because an absorber row follows every warned row. One warning on each warned row spans both (the credited
 * one if it is there, else the first), so a tall warning grows the absorber and not its neighbours. A "+N more" takes the
 * row after its own column's last occupied row, and runs from there to the end of the grid ({@code toEnd}), so that it
 * grows no row another column's lanes sit on. In a column a night run joins to its neighbour it keeps a row of its own.
 */
function dayRows(block, creditKey, joined) {
  const warned = [...new Set(block.lanes.filter((lane) => lane.warn).map((lane) => lane.row))];
  const spanning = new Set(warned.map((row) => {
    const onRow = block.lanes.filter((lane) => lane.warn && lane.row === row);
    return (onRow.find((lane) => lane.key === creditKey) ?? onRow[0]).key;
  }));
  const lanes = block.lanes.map((lane) => ({
    ...lane,
    row: 1 + lane.row + warned.filter((row) => row < lane.row).length,
    rowSpan: spanning.has(lane.key) ? 2 : 1,
  }));
  const lastRow = (col) => lastOf(lanes.filter((lane) => covers(lane, col)).map((lane) => lane.row + lane.rowSpan - 1));
  const more = block.more.map((item) => ({ ...item, row: lastRow(item.col) + 1, toEnd: !joined.has(item.col) }));
  return { labels: block.labels, lanes, more };
}

/** The labelled columns grouped into stacks: neighbours a night run spans share one. */
function joinedColumns(block) {
  return block.labels.map((label) => label.col).reduce((groups, col) => {
    const group = groups[groups.length - 1];
    const prev = group?.[group.length - 1];
    if (group && block.lanes.some((lane) => covers(lane, prev) && covers(lane, col))) group.push(col);
    else groups.push([col]);
    return groups;
  }, []);
}

/**
 * Where a night over these columns starts: the row after the last one their day content uses, or the row of a
 * "+N more" that runs to the end of the grid, which the night then stands clear of by margin ({@code underMore}).
 */
function nightStart(day, cols) {
  if (!day) return { row: 1, underMore: false };
  const button = cols.length === 1 ? day.more.find((item) => item.col === cols[0] && item.toEnd) : undefined;
  if (button) return { row: button.row, underMore: true };
  const end = lastOf(cols.flatMap((col) => [
    ...day.labels.filter((label) => label.col === col).map(() => 1),
    ...day.lanes.filter((lane) => covers(lane, col)).map((lane) => lane.row + lane.rowSpan - 1),
    ...day.more.filter((item) => item.col === col).map((item) => item.row),
  ]));
  return { row: end + 1, underMore: false };
}

/**
 * One night stack: its own small grid of its columns. Its labels are row 1, its lanes follow on the block's rows, and
 * each "+N more" takes the row after its own column's last lane. Columns are relative to the stack.
 */
function nightStack(block, cols, day) {
  const start = cols[0];
  const lanes = block.lanes.filter((lane) => cols.some((col) => covers(lane, col))).map((lane) => ({
    ...lane, row: lane.row + 1, rowSpan: 1, startCol: lane.startCol - start + 1, endCol: lane.endCol - start + 1,
  }));
  const relative = (item) => ({ ...item, col: item.col - start + 1 });
  return {
    start,
    span: cols.length,
    ...nightStart(day, cols),
    labels: block.labels.filter((label) => cols.includes(label.col)).map(relative),
    lanes,
    more: block.more.filter((item) => cols.includes(item.col)).map(relative).map((item) => ({
      ...item, row: lastOf(lanes.filter((lane) => covers(lane, item.col)).map((lane) => lane.row)) + 1,
    })),
  };
}

/**
 * The desktop's physical placement of {@link layoutBlocks}' result ("Nights under their own day" in
 * days-ahead-lanes-plan.md). The day block keeps its assigned rows ({@link dayRows}); each night is a stack that starts
 * where its own columns' day content ends ({@link nightStart}), so a night sits under its own day however long the
 * other columns are.
 *
 * @param {Array<object>} blocks what {@code layoutBlocks} returned for every column
 * @param {?string} [creditKey] the warning lane that carries the source credit
 * @returns {{rows: number, day: ?{labels: Array<object>, lanes: Array<object>, more: Array<object>},
 *          stacks: Array<object>}} {@code rows} is the number of auto rows the day content uses (at least one); a
 *          button that runs to the end of the grid makes none
 */
export function desktopPlacement(blocks, creditKey = null) {
  const dayBlock = blocks.find((block) => block.block === 'day');
  const night = blocks.find((block) => block.block === 'night');
  const groups = night ? joinedColumns(night) : [];
  const joined = new Set(groups.filter((cols) => cols.length > 1).flat());
  const day = dayBlock ? dayRows(dayBlock, creditKey, joined) : null;
  const stacks = groups.map((cols) => nightStack(night, cols, day));
  const rows = day
    ? Math.max(1, ...day.lanes.map((lane) => lane.row + lane.rowSpan - 1),
      ...day.more.filter((item) => !item.toEnd).map((item) => item.row))
    : 1;
  return { rows, day, stacks };
}

/**
 * The grid of the warning lanes above the cards: their own rows, then the source line, in the warnings' own columns.
 * A line with no warning above it (a stale feed) keeps the full width.
 */
export function footerLayout(warningLanes) {
  const row = warningLanes.reduce((max, lane) => Math.max(max, lane.row), 0) + 1;
  const start = warningLanes.length > 0 ? Math.min(...warningLanes.map((lane) => lane.startCol)) : 1;
  const end = warningLanes.length > 0 ? Math.max(...warningLanes.map((lane) => lane.endCol)) + 1 : -1;
  return { row, start, end };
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

/** Whether the PEAK tag is drawn: only where the peak's own day is drawn (a phone's day, else the lane's days). */
export function showsPeak(lane, date) {
  return Boolean(lane.peak) && (date === null ? lane.dates.includes(lane.peak) : lane.peak === date);
}

/** The span a warning lane speaks: the phone's day, else its first day or the first to last. */
export function warningSpan(lane, date) {
  const first = lane.dates[0];
  const last = lane.dates[lane.dates.length - 1];
  if (date !== null) return longWeekday(date);
  return lane.dates.length > 1 ? `${longWeekday(first)} to ${longWeekday(last)}` : longWeekday(first);
}
