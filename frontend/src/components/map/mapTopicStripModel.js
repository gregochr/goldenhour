/**
 * The Map view's hot-topics strip, as pure view-model steps (the strip's component keeps only the
 * wiring). Every value here is a join or a word choice over the served {@code fourDayGrid}; nothing is
 * derived that the server did not already say (CLAUDE.md, "Backend-heavy").
 */
import { barTarget, columnWord, labelTarget, markPhrase } from '../../utils/mapTopics.js';
import { barLightState } from '../../utils/mapTopicDays.js';

/** Appended to a locked door's name when it has nothing to open (the phone, no coastal spot in view). */
export const DOOR_DISABLED_SUFFIX = ', no coastal spot in view';

/** No locked types: every row is an ordinary topic door (PRO, Admin, and every bare render). */
const NO_LOCKED_TYPES = [];

/** The phone sheet's own preference (M4): a rotate across 640px must not carry one variant's choice into the other. */
export const TOPIC_STRIP_OPEN_SHEET_KEY = 'mapTopicStripOpenSheet';

/** The sheet variant's row heights (px): a 32px row, and 44px for the Big seas row while a tick is drawn. */
const SHEET_ROW_PX = 32;
const SHEET_SEAS_ROW_PX = 44;

/** The panel's rows: 24px, and 36px for the Big seas row while a tick is drawn. */
const PANEL_ROW_PX = 24;
const PANEL_SEAS_ROW_PX = 36;

/** A tide row that carries a sub-line ("peak Tue · 4.9 m") is 32px on the panel; the sheet's rows already are. */
const SUB_ROW_PX = 32;

/** The sheet's stored preference as true / false, or null when there is none (or storage is unavailable). */
export function readOpenPreference(key) {
  try {
    const v = localStorage.getItem(key);
    if (v === '1') return true;
    if (v === '0') return false;
    return null;
  } catch {
    return null;
  }
}

/** Stores the sheet's preference as '1' or '0'; a storage failure leaves the in-memory state to hold the choice. */
export function writeOpenPreference(key, open) {
  try {
    localStorage.setItem(key, open ? '1' : '0');
  } catch {
    // Storage unavailable: the in-memory state still holds the choice for this session.
  }
}

/**
 * Whether the strip is drawn open, and whether `held` applies. The sheet's open state is its stored
 * preference (else {@code openByDefault}); the panel's is the owner's when controlled, else the local flag.
 * The sheet has no tide strip, so it ignores `held`; a held panel is drawn closed.
 *
 * @returns {{isHeld: boolean, open: boolean}}
 */
export function resolveOpen({
  inSheet, pref, openByDefault, controlled, openProp, localOpen, held,
}) {
  let stored = localOpen;
  if (inSheet) stored = pref ?? openByDefault;
  else if (controlled) stored = openProp;
  const isHeld = held && !inSheet;
  return { isHeld, open: stored && !isHeld };
}

/** "Friday sunrise" or "Friday sunrise to Saturday sunset" for a bar's columns. */
export function spanWords(grid, bar) {
  return bar.start === bar.end
    ? columnWord(grid, bar.start)
    : `${columnWord(grid, bar.start)} to ${columnWord(grid, bar.end)}`;
}

/** "King tide selected; window moved to Friday sunrise": spoken once the window has changed. */
export function movedMessage(grid, topicRow, column) {
  return `${topicRow.name} selected; window moved to ${columnWord(grid, column)}`;
}

/**
 * The columns the "you are here" shade covers: one for a window, the whole day for the daylight
 * High-water row. A grid without `currentSpan` (an older caller) falls back to the single column.
 */
export function shadeSpan(grid) {
  const cur = grid.currentColumn;
  return grid.currentSpan ?? (cur >= 0 ? { start: cur, end: cur } : null);
}

/** The High-water ticks sit on the Big seas row, the only row that has a day with high water on it. */
export function hwTicksFor(grid, seasRowIndex) {
  return seasRowIndex >= 0 && Array.isArray(grid.hwTicks) ? grid.hwTicks : [];
}

/** One topic row's track height in px: the taller Big seas track is for its High-water ticks only. */
function rowTrackPx(row, index, { seasRowIndex, tickCount, inSheet }) {
  if (index === seasRowIndex && tickCount > 0) return inSheet ? SHEET_SEAS_ROW_PX : PANEL_SEAS_ROW_PX;
  const base = inSheet ? SHEET_ROW_PX : PANEL_ROW_PX;
  return row.sub && !inSheet ? SUB_ROW_PX : base;
}

/**
 * The grid's `grid-template-rows`: the two header rows size to content, then one track per topic row,
 * then an auto track for the tide-at-the-light detail line when there is one.
 */
export function trackRowsFor(grid, { seasRowIndex, tickCount, inSheet }) {
  return [
    'auto', 'auto',
    ...grid.rows.map((r, i) => `${rowTrackPx(r, i, { seasRowIndex, tickCount, inSheet })}px`),
    ...(grid.tideDetail ? ['auto'] : []),
  ].join(' ');
}

/** Whether the grid needs its own `grid-template-rows` (a tick, a sub-line or a detail line is drawn). */
export function needsCustomRows(grid, tickCount) {
  return tickCount > 0 || grid.rows.some((r) => r.sub) || grid.tideDetail != null;
}

/** The peak sub-line under a tide row's name: the sheet keeps the day only. */
export function subLineText(sub, inSheet) {
  if (inSheet || !sub.range) return `peak ${sub.dow.slice(0, 3)}`;
  return `peak ${sub.dow.slice(0, 3)} · ${sub.range}`;
}

/**
 * A topic label button's accessible name. The toggle's name must not flip with its state
 * (`aria-pressed` carries that); a locked row opens the upsell, so "show on the map" / "jump to ..."
 * would be false; a row with a sub-line names it after the row's name.
 */
export function labelNameFor(grid, topicRow, {
  onHere, rowLocked, doorDisabled, subText,
}) {
  const first = topicRow.on.findIndex((on, c) => on && grid.columns[c]?.interactive);
  const jump = first >= 0 ? `jump to ${columnWord(grid, first)}` : 'no window to open';
  let name = onHere
    ? `${topicRow.name}: show on the map`
    : `${topicRow.name}: ${jump}`;
  if (rowLocked) name = `${topicRow.name}, a Pro map view${doorDisabled ? DOOR_DISABLED_SUFFIX : ''}`;
  if (subText) name = name.replace(`${topicRow.name}:`, `${topicRow.name}, ${subText}:`);
  return name;
}

/** The label button's `aria-disabled`: a locked door is disabled only with nothing to open, else when no jump exists. */
export function labelAriaDisabled(rowLocked, doorDisabled, labelGo) {
  if (rowLocked) return doorDisabled ? 'true' : undefined;
  return labelGo ? undefined : 'true';
}

/**
 * Everything one topic row's label button needs.
 *
 * @returns {{rowLocked: boolean, isSelected: boolean, onHere: boolean, tall: boolean, sub: ?object,
 *   subText: ?string, labelName: string, ariaDisabled: ?string}}
 */
export function labelView(grid, topicRow, ctx) {
  const {
    lockedTopicTypes, selectedType, currentTypes, door, inSheet, hwTicks,
  } = ctx;
  const rowLocked = lockedTopicTypes.includes(topicRow.type);
  const onHere = currentTypes.includes(topicRow.type);
  // The tide runs' peak (served: tideRun.peak) rides under the name; the sheet keeps the day only.
  const sub = !rowLocked && topicRow.sub ? topicRow.sub : null;
  const subText = sub ? subLineText(sub, inSheet) : null;
  return {
    rowLocked,
    isSelected: !rowLocked && topicRow.type === selectedType,
    onHere,
    tall: Boolean(topicRow.bigSeas) && hwTicks.length > 0,
    sub,
    subText,
    labelName: labelNameFor(grid, topicRow, {
      onHere, rowLocked, doorDisabled: door.disabled, subText,
    }),
    ariaDisabled: labelAriaDisabled(rowLocked, door.disabled, labelTarget(grid, topicRow, onHere)),
  };
}

/** A bar's spoken span: its columns, then the tide-at-the-light marks inside it when there are any. */
export function barSpan(grid, topicRow, bar) {
  const markWords = markPhrase(topicRow, bar);
  return markWords ? `${spanWords(grid, bar)}, ${markWords}` : spanWords(grid, bar);
}

/** A locked bar's accessible name. */
export function lockedBarName(topicRow, span, doorDisabled) {
  return `${topicRow.name}, ${span}, a Pro map view${doorDisabled ? DOOR_DISABLED_SUFFIX : ''}`;
}

/** An unpressable bar's screen-reader text. */
export function deadBarName(topicRow, span) {
  return `${topicRow.name}, ${span}, no window to open`;
}

/** A pressable bar's accessible name: where it opens, or that it is the current window (and selected). */
export function openBarName(grid, topicRow, span, target, isSelected) {
  if (target.stay) return `${topicRow.name}, ${span}, current window${isSelected ? ', selected' : ''}`;
  return `${topicRow.name}, ${span}, opens ${columnWord(grid, target.column)}`;
}

/**
 * Everything one bar needs besides its markup.
 *
 * @returns {{covers: boolean, target: ?object, span: string}}
 */
export function barView(grid, topicRow, bar, { shade, onHere }) {
  return {
    covers: shade != null && shade.start <= bar.end && shade.end >= bar.start && onHere,
    target: barTarget(grid, bar, onHere),
    span: barSpan(grid, topicRow, bar),
  };
}

/** The tide-at-the-light detail line's sun clause ("Sunrise 06:12"). */
export function tideSunText(detail) {
  return `${detail.sunWord}${detail.eventTime ? ` ${detail.eventTime}` : ''}`;
}

/** The aligned detail's tide clause ("High water 06:40"). */
export function tideKindText(detail) {
  return `${detail.kindWord} water${detail.time ? ` ${detail.time}` : ''}`;
}

/** The mid-tide detail's clause: its kind and time when served, else nothing. */
export function tideMidKindText(detail) {
  return detail.time ? ` · ${detail.kindWord} water ${detail.time}` : '';
}

/** The detail's gap clause (", 28 min after"), or nothing. */
export function tideGapText(detail) {
  return detail.gap ? `, ${detail.gap}` : '';
}

/** The aligned detail's height clause (" · 4.9 m"), or nothing. */
export function tideHeightText(detail) {
  return detail.height ? ` · ${detail.height}` : '';
}

/** The `data-align` the detail line carries: served, else mid tide. */
export function tideAlignAttr(detail) {
  return detail.align ?? 'mid';
}

/** The bar's `data-light`: the panel's current day glows the selected window and dashes the same day's other light. */
export function barLight(grid, bar, inSheet) {
  return inSheet ? undefined : (barLightState(grid, bar) ?? undefined);
}

/** The columns drawn as past (a window row that cannot be pressed). */
export function pastColumns(grid) {
  return grid.columns.filter((col) => col.row != null && !col.interactive);
}

/** The "you are here" shade's `grid-area`. */
export function shadeArea(shade, rowCount) {
  return `1 / ${shade.start + 2} / ${rowCount + 3} / ${shade.end + 3}`;
}

/** A past column's `grid-area`. */
export function pastArea(index, rowCount) {
  return `1 / ${index + 2} / ${rowCount + 3} / ${index + 3}`;
}

/** A day head's `grid-area`: its two columns, in the first header row. */
export function dayHeadArea(dayIndex) {
  return `1 / ${dayIndex * 2 + 2} / 2 / ${dayIndex * 2 + 4}`;
}

/** A sunrise or sunset arrow's `grid-area`: its column, in the second header row. */
export function arrowArea(columnIndex) {
  return `2 / ${columnIndex + 2}`;
}

/** A topic label's `grid-area`: the first column of its row. */
export function labelArea(gridRow) {
  return `${gridRow} / 1`;
}

/** A bar's `grid-area`: its row, from its first column to its last. */
export function barArea(gridRow, bar) {
  return `${gridRow} / ${bar.start + 2} / ${gridRow + 1} / ${bar.end + 3}`;
}

/** A tide-at-the-light mark's `grid-area`: its row and column. */
export function markArea(gridRow, column) {
  return `${gridRow} / ${column + 2}`;
}

/** A High-water tick wrapper's `grid-area`: its row, over the day's two columns. */
export function hwArea(gridRow, tick) {
  return `${gridRow} / ${tick.day * 2 + 2} / ${gridRow + 1} / ${tick.day * 2 + 4}`;
}

/** The tide-at-the-light detail line's `grid-area`: the full-width row under the topic rows. */
export function detailArea(rowCount) {
  return `${rowCount + 3} / 1 / ${rowCount + 4} / -1`;
}

/** The strip's props that default when undefined (a null stays null, as a default parameter would leave it). */
function stripDefaults() {
  return {
    selectedType: null,
    held: false,
    heldReason: '',
    fallbackFocus: null,
    variant: 'panel',
    openByDefault: false,
    lockedTopicTypes: NO_LOCKED_TYPES,
    upsellOpen: false,
    doorPopup: true,
    doorDisabled: false,
  };
}

/** The strip's props with each undefined one replaced by its default; every other prop passes through as given. */
export function resolveStripProps(props) {
  const defaults = stripDefaults();
  const resolved = { ...props };
  Object.keys(defaults).forEach((key) => {
    if (resolved[key] === undefined) resolved[key] = defaults[key];
  });
  return resolved;
}

/** What a locked row's door needs: whether it pops a dialog, whether it has nothing to open, and the upsell's state. */
export function doorFor(p) {
  return {
    popup: p.doorPopup, disabled: p.doorDisabled, upsellOpen: p.upsellOpen, upsellId: p.upsellId,
  };
}
