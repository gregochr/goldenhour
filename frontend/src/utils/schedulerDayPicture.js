import {
  ZOOM_DAY,
  fireStartMs,
  fireWidthPx,
  instantMs,
  markShape,
  onAxis,
  pictureAxis,
  rowHeightFor,
  timeToX,
} from './schedulerDay.js';
import {
  fireTip,
  problemTip,
  relatedKeys,
  repeatingRowTip,
  rowTip,
  watchdogTip,
  watchdogWindows,
  wouldBeTip,
} from './schedulerDayOverlays.js';

/**
 * Pure layout for the Day picture ({@code DayPicture}): the plot's geometry, each row's marks, and every tooltip the
 * picture can show, all worked out before anything is drawn.
 */

/** The smallest the plot is drawn, px, whatever the container says. */
export const MIN_PLOT_WIDTH = 360;

/** Geometry, px: the space above the first row (the sun labels) and below the last (the axis labels). */
export const TOP_PAD = 36;
export const BOTTOM_PAD = 24;

/** The room between the scheduled rows and the repeating ones, for the "Repeating through the day" divider, px. */
export const DIVIDER_HEIGHT = 24;

/** Where a row label's tooltip is anchored in the plot, px from its left edge. */
export const LABEL_TIP_X = 8;

/** The id of each thing's tooltip: the parts that build a tooltip and the parts that open it must agree. */
export const tipIds = {
  row: (jobKey) => `row:${jobKey}`,
  watchdog: (jobKey, i) => `watchdog:${jobKey}:${i}`,
  deadline: (jobKey, i) => `watchdog-deadline:${jobKey}:${i}`,
  wouldBe: (jobKey, index) => `wouldbe:${jobKey}:${index}`,
  fire: (jobKey, index) => `fire:${jobKey}:${index}`,
  problem: (jobKey, i) => `problem:${jobKey}:${i}`,
};

/** The fires of a list that are on the axis, each with its place in the list. */
const onPicture = (fires, axis) => fires
  .map((fire, index) => ({ fire, index }))
  .filter(({ fire }) => onAxis(fireStartMs(fire), axis));

/**
 * One scheduled row's marks on the axis: its fires with their x, width, shape and neighbour gaps, its would-be fires,
 * and the watchdog windows that reach the axis.
 */
function rowMarks(row, { axis, width, xOf, clock, windows, allWindows, cy }) {
  const shownFires = onPicture(row.fires, axis);
  const xs = shownFires.map(({ fire }) => xOf(fireStartMs(fire)));
  const widths = shownFires.map(({ fire }) => fireWidthPx(fire, axis, width, clock));
  const gapBefore = (list, i) => (i > 0 ? list[i] - list[i - 1] : Infinity);
  const gapAfter = (list, i) => (i < list.length - 1 ? list[i + 1] - list[i] : Infinity);
  const wouldBeFires = onPicture(row.wouldBe, axis);
  const wouldBeXs = wouldBeFires.map(({ fire }) => xOf(fireStartMs(fire)));
  // Every window of the day gives the words (so a fire says the same on the whole day and the close-up).
  const rowWindows = allWindows.filter((w) => w.jobKey === row.jobKey);
  return {
    row,
    cy,
    windows: windows.filter((w) => w.jobKey === row.jobKey),
    allWindows: rowWindows,
    wouldBe: wouldBeFires.map(({ fire, index }, i) => ({
      fire, index, x: wouldBeXs[i], gapNextPx: gapAfter(wouldBeXs, i),
    })),
    fires: shownFires.map(({ fire, index }, i) => {
      const gapPrevPx = gapBefore(xs, i);
      const gapNextPx = gapAfter(xs, i);
      const shape = markShape({
        widthPx: widths[i], gapPrevPx, gapNextPx, prevWidthPx: i > 0 ? widths[i - 1] : 0,
      });
      return {
        fire,
        index,
        x: xs[i],
        widthPx: widths[i],
        shape,
        gapPrevPx,
        gapNextPx,
        // A window belongs to one fire (the one inside or just before it), not to every fire on the row.
        window: rowWindows.find((w) => w.ownerAtMs === instantMs(fire.at)) ?? null,
      };
    }),
  };
}

/** The centre y of each row, the repeating ones below the scheduled. */
function centresOf(drawnRows, repeatingRows, repeatingTop, rowHeight) {
  return {
    ...Object.fromEntries(drawnRows.map((row, i) => [row.jobKey, TOP_PAD + i * rowHeight + rowHeight / 2])),
    ...Object.fromEntries(repeatingRows.map((row, i) => [row.jobKey, repeatingTop + i * rowHeight + rowHeight / 2])),
  };
}

/** The rows the zoom draws: in the close-up a scheduled job with nothing in the window has no row. */
function rowsOnZoom(rows, zoom, axis) {
  const inWindow = (fire) => onAxis(fireStartMs(fire), axis);
  return zoom === ZOOM_DAY ? rows : rows.filter((row) => row.fires.some(inWindow) || row.wouldBe.some(inWindow));
}

/** Which rows are dimmed while a job is selected. */
function dimming(selectedKey, links, rows) {
  const related = relatedKeys(selectedKey, links, rows.map((row) => row.jobKey));
  return (key) => related != null && !related.has(key);
}

/**
 * The picture's layout for a zoom, a width and a row height.
 *
 * @param {object} input the served day, the rows, the links, the selected job, the zoom, the clock, whether this is a
 *   phone and the plot's width
 * @returns {object|null} null when the day has no axis
 */
export function pictureLayout({
  day, rows, repeatingRows, links, selectedKey, zoom, nowMs, isMobile, width,
}) {
  const picture = pictureAxis(day, zoom);
  if (!picture) return null;
  const { axis, grid } = picture;
  const drawnRows = rowsOnZoom(rows, zoom, axis);
  const rowHeight = rowHeightFor(isMobile);
  const dividerHeight = repeatingRows.length > 0 ? DIVIDER_HEIGHT : 0;
  const repeatingTop = TOP_PAD + drawnRows.length * rowHeight + dividerHeight;
  const height = repeatingTop + repeatingRows.length * rowHeight + BOTTOM_PAD;
  const xOf = (ms) => timeToX(ms, axis, width);
  const rowCenters = centresOf(drawnRows, repeatingRows, repeatingTop, rowHeight);
  const showNow = day.isToday === true && onAxis(nowMs, axis) && nowMs < axis.endMs;
  const clock = { nowMs, isToday: showNow };
  const allWindows = watchdogWindows(day, rows);
  // Only the windows that reach the axis are drawn.
  const windows = allWindows.filter((w) => w.deadlineMs >= axis.startMs && w.startMs <= axis.endMs);
  return {
    axis,
    grid,
    width,
    height,
    rowHeight,
    repeatingTop,
    plotBottom: height - BOTTOM_PAD,
    xOf,
    rowCenters,
    showNow,
    clock,
    drawnRows,
    repeatingRows,
    dimmed: dimming(selectedKey, links, [...drawnRows, ...repeatingRows]),
    marks: drawnRows.map((row) => rowMarks(row, {
      axis, width, xOf, clock, windows, allWindows, cy: rowCenters[row.jobKey],
    })),
    allWindows,
  };
}

/** The tooltips of one scheduled row's marks. */
function markTips({ row, cy, windows, wouldBe, fires }, xOf) {
  return [
    ...windows.flatMap((w, i) => {
      const tip = { x: xOf(w.deadlineMs), y: cy, content: watchdogTip(row, w) };
      return [[tipIds.watchdog(row.jobKey, i), tip], [tipIds.deadline(row.jobKey, i), tip]];
    }),
    ...wouldBe.map(({ fire, index, x }) => [tipIds.wouldBe(row.jobKey, index), { x, y: cy, content: wouldBeTip(row, fire) }]),
    ...fires.map(({ fire, index, x, window }) => [
      tipIds.fire(row.jobKey, index), { x, y: cy, content: fireTip(row, fire, window) },
    ]),
  ];
}

/**
 * Every tooltip the picture can show, by id. The open one is looked up here, so its content is always built from the
 * data being drawn now, never from a copy taken when it opened.
 *
 * @param {object} layout from {@link pictureLayout}
 * @param {boolean} isToday whether the served day is today
 * @returns {Map<string, {x: number, y: number, content: object}>}
 */
export function pictureTips(layout, isToday) {
  const { xOf, rowCenters, marks, repeatingRows, allWindows } = layout;
  const label = (row, content) => [tipIds.row(row.jobKey), { x: LABEL_TIP_X, y: rowCenters[row.jobKey], content }];
  return new Map([
    ...marks.map(({ row }) => label(row, rowTip(row, allWindows.filter((w) => w.jobKey === row.jobKey)))),
    ...repeatingRows.map((row) => label(row, repeatingRowTip(row, isToday))),
    ...marks.flatMap((entry) => markTips(entry, xOf)),
    ...repeatingRows.flatMap((row) => row.problems.map((problem, i) => [
      tipIds.problem(row.jobKey, i), { x: xOf(problem.atMs), y: rowCenters[row.jobKey], content: problemTip(row, problem) },
    ])),
  ]);
}
