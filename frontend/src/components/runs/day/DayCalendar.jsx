import { useEffect, useId, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { visibleDialogOpen } from '../../../hooks/usePanelEscape.js';
import useRunCalendar from '../../../hooks/useRunCalendar.js';
import {
  addMonthsClamped, formatDay, monthCells, monthLabel, monthOf, sameMonth,
} from '../../../utils/travelDays.js';
import { shiftDateStr } from '../../../utils/mapDates.js';
import { formatGbp } from '../../../utils/runsDay.js';

/** The weekday heads, Monday first. */
const HEADS = [
  { key: 'mon', text: 'M' }, { key: 'tue', text: 'T' }, { key: 'wed', text: 'W' }, { key: 'thu', text: 'T' },
  { key: 'fri', text: 'F' }, { key: 'sat', text: 'S' }, { key: 'sun', text: 'S' },
];

const NAV_BUTTON = 'size-7 rounded-md text-read text-ink-2 transition-colors enabled:cursor-pointer '
  + 'enabled:hover:bg-wash/8 enabled:hover:text-ink disabled:opacity-30 focus-visible:outline-2 '
  + 'focus-visible:outline-focus max-[639px]:size-11';

/** A month as the {@code YYYY-MM} the server asks for. */
function monthKey({ year, month0 }) {
  return `${year}-${String(month0 + 1).padStart(2, '0')}`;
}

/** A month as a number that orders: its index in months. */
const monthIndex = ({ year, month0 }) => year * 12 + month0;

/** The cell's words for assistive tech and the hover tooltip: "Sun 1 Nov · 14 runs · £4.12 · 2 need attention". */
function cellText(iso, entry, now) {
  const parts = [formatDay(iso, now)];
  if (entry) {
    parts.push(`${entry.runs} ${entry.runs === 1 ? 'run' : 'runs'}`);
    parts.push(`${formatGbp(entry.spendGbp)}${entry.spendComplete === false ? ' so far' : ''}`);
    if (entry.attention > 0) parts.push(`${entry.attention} need attention`);
  }
  return parts.join(' · ');
}

/** The spend bar: an SVG rect (presentation attributes, no inline style) whose width is the day's share of the max. */
function SpendBar({ share }) {
  return (
    <svg
      className="absolute bottom-1 left-1.5 right-1.5 h-[3px] w-[calc(100%-12px)]"
      viewBox="0 0 100 3"
      preserveAspectRatio="none"
      aria-hidden="true"
      data-testid="runs-cal-bar"
      data-share={share.toFixed(3)}
    >
      <rect x="0" y="0" width={Math.max(6, share * 100)} height="3" rx="1.5" className="fill-tide" />
    </svg>
  );
}

SpendBar.propTypes = { share: PropTypes.number.isRequired };

/** The day a movement key takes the cursor to, or null for a key that does not move it. */
function calendarKeyTarget(key, cursor, cells) {
  switch (key) {
    case 'ArrowLeft': return shiftDateStr(cursor, -1);
    case 'ArrowRight': return shiftDateStr(cursor, 1);
    case 'ArrowUp': return shiftDateStr(cursor, -7);
    case 'ArrowDown': return shiftDateStr(cursor, 7);
    case 'PageUp': return addMonthsClamped(cursor, -1);
    case 'PageDown': return addMonthsClamped(cursor, 1);
    case 'Home':
    case 'End': {
      const col = cells.find((cell) => cell.iso === cursor)?.col ?? 0;
      return shiftDateStr(cursor, key === 'Home' ? -col : 6 - col);
    }
    default: return null;
  }
}

/** The month on screen and the cursor in it; {@code moveTo} keeps the cursor between the earliest day and today. */
function useCalendarCursor({ date, today, earliestDay }) {
  const [viewMonth, setViewMonth] = useState(() => monthOf(date));
  const [cursor, setCursor] = useState(date);

  function moveTo(iso) {
    let next = iso;
    if (next > today) next = today;
    if (earliestDay != null && next < earliestDay) next = earliestDay;
    setCursor(next);
    const target = monthOf(next);
    if (!sameMonth(target, viewMonth)) setViewMonth(target);
  }

  return { viewMonth, cursor, setCursor, moveTo };
}

/** What closes the calendar from outside: Escape, a press elsewhere, and its pane going hidden. */
function useCalendarDismiss({ rootRef, anchorRef, onClose }) {
  // Esc closes this first: a capture listener, so the open panel's own Esc (a bubble listener) never sees the event.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (visibleDialogOpen() || rootRef.current?.closest('[hidden]')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [rootRef, onClose]);

  // An outside press closes it (the date button toggles it, so a press there is not "outside").
  useEffect(() => {
    const onPointerDown = (event) => {
      const target = event.target;
      if (rootRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [rootRef, onClose, anchorRef]);

  // The Operations pane stays mounted, hidden, behind the Map and Plan tabs: a calendar left open closes when it goes.
  useEffect(() => {
    const observer = new MutationObserver(() => {
      if (rootRef.current?.closest('[hidden]')) onClose(false);
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    return () => observer.disconnect();
  }, [rootRef, onClose]);
}

/** The month's name between the Previous and Next buttons; {@code onStep} takes -1 or 1. */
function MonthNav({ label, canGoBack, canGoForward, onStep }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <button
        type="button"
        className={NAV_BUTTON}
        aria-label="Previous month"
        disabled={!canGoBack}
        onClick={() => onStep(-1)}
        data-testid="runs-cal-prev"
      >
        {'‹'}
      </button>
      <h3 className="text-ctl font-semibold text-ink" data-testid="runs-cal-month">
        {label.month} {label.year}
      </h3>
      <button
        type="button"
        className={NAV_BUTTON}
        aria-label="Next month"
        disabled={!canGoForward}
        onClick={() => onStep(1)}
        data-testid="runs-cal-next"
      >
        {'›'}
      </button>
    </div>
  );
}

MonthNav.propTypes = {
  label: PropTypes.shape({ month: PropTypes.string, year: PropTypes.oneOfType([PropTypes.number, PropTypes.string]) }).isRequired,
  canGoBack: PropTypes.bool.isRequired,
  canGoForward: PropTypes.bool.isRequired,
  onStep: PropTypes.func.isRequired,
};

/** One day of the month; a day of a neighbouring month is an empty, hidden cell. */
function DayCell({ id, cell, entry, enabled, selected, atCursor, now, maxSpend }) {
  if (!cell.inMonth) return <div role="gridcell" aria-hidden="true" className="h-10" />;
  const text = cellText(cell.iso, entry, now);
  let tone = 'bg-chip text-ink-2';
  if (selected) tone = 'bg-ink text-bg';
  else if (!enabled) tone = 'bg-chip/40 text-ink-4';
  return (
    <div
      id={id}
      role="gridcell"
      aria-selected={selected}
      aria-disabled={!enabled}
      aria-current={cell.isToday ? 'date' : undefined}
      aria-label={text}
      title={text}
      data-date={cell.iso}
      data-cursor={atCursor}
      className={`relative flex h-10 items-center justify-center rounded-md tabular-nums text-row ${tone} ${
        enabled ? 'cursor-pointer hover:bg-wash/10 hover:text-ink' : 'cursor-not-allowed'
      } ${cell.isToday ? 'inset-ring-[1.5px] inset-ring-ink' : ''} ${
        atCursor ? 'group-focus-visible:outline-2 group-focus-visible:outline-offset-1 group-focus-visible:outline-focus' : ''
      }`}
      data-testid={`runs-cal-cell-${cell.iso}`}
    >
      {cell.day}
      {entry?.attention > 0 && (
        <span
          className="absolute right-1 top-1 size-[5px] rounded-full bg-caution"
          aria-hidden="true"
          data-testid={`runs-cal-dot-${cell.iso}`}
        />
      )}
      {entry && maxSpend > 0 && Number(entry.spendGbp) > 0 && (
        <SpendBar share={Number(entry.spendGbp) / maxSpend} />
      )}
    </div>
  );
}

DayCell.propTypes = {
  id: PropTypes.string.isRequired,
  cell: PropTypes.shape({
    iso: PropTypes.string.isRequired,
    day: PropTypes.number,
    inMonth: PropTypes.bool,
    isToday: PropTypes.bool,
  }).isRequired,
  entry: PropTypes.object,
  enabled: PropTypes.bool.isRequired,
  selected: PropTypes.bool.isRequired,
  atCursor: PropTypes.bool.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  maxSpend: PropTypes.number.isRequired,
};

/** The month's loading and error line; the live region is always there, so a failure is announced. */
function MonthStatus({ calendar }) {
  return (
    <div className="mt-2 min-h-5 text-row" aria-live="polite">
      {calendar.loading && (
        <span className="text-ink-2 animate-pulse motion-reduce:animate-none" data-testid="runs-cal-loading">
          Loading the month{'…'}
        </span>
      )}
      {calendar.error && (
        <span className="text-danger" data-testid="runs-cal-error">
          Couldn&apos;t load this month.{' '}
          <button
            type="button"
            className="underline focus-visible:outline-2 focus-visible:outline-focus"
            onClick={calendar.retry}
            data-testid="runs-cal-retry"
          >
            Retry
          </button>
        </span>
      )}
    </div>
  );
}

MonthStatus.propTypes = {
  calendar: PropTypes.shape({ loading: PropTypes.bool, error: PropTypes.string, retry: PropTypes.func }).isRequired,
};

/** The legend for the bar and the dot, and Jump to today. */
function CalendarFoot({ onJumpToday }) {
  return (
    <div className="mt-1 flex items-center justify-between gap-3 text-row text-ink-2">
      <span className="inline-flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[3px] w-3 rounded-full bg-tide" aria-hidden="true" />spend
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-[5px] rounded-full bg-caution" aria-hidden="true" />needs attention
        </span>
      </span>
      <button
        type="button"
        className="rounded-sm px-1 text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus max-[639px]:min-h-11"
        onClick={onJumpToday}
        data-testid="runs-cal-jump-today"
      >
        Jump to today
      </button>
    </div>
  );
}

CalendarFoot.propTypes = { onJumpToday: PropTypes.func.isRequired };

/**
 * The weekday heads and the month's grid: the one focusable widget, with the cursor's keys, the click on a day and the
 * six weeks of cells. The calendar holds {@code gridRef} so it can focus the grid when it opens.
 */
function MonthGrid({
  gridRef, label, cells, cursor, date, selectable, byDate, maxSpend, now, onPick, onCursorChange, onCursorMove,
}) {
  const idPrefix = useId();
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  function handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (selectable(cursor)) onPick(cursor);
      return;
    }
    const next = calendarKeyTarget(event.key, cursor, cells);
    if (next == null) return;
    event.preventDefault();
    onCursorMove(next);
  }

  function handleClick(event) {
    const cell = event.target instanceof Element ? event.target.closest('[data-date]') : null;
    if (!cell || !gridRef.current.contains(cell)) return;
    const iso = cell.dataset.date;
    onCursorChange(iso);
    if (selectable(iso)) onPick(iso);
  }

  return (
    <>
      <div className="mb-1 grid grid-cols-7 gap-1" aria-hidden="true">
        {HEADS.map((head) => (
          <span key={head.key} className="text-center tabular-nums text-kicker text-ink-2">{head.text}</span>
        ))}
      </div>
      {/* The grid is the one focusable widget; the cells are not. Its key and click handlers are the widget's own. */}
      <div
        ref={gridRef}
        role="grid"
        tabIndex={0}
        aria-label={`${label.month} ${label.year}`}
        aria-activedescendant={`${idPrefix}-${cursor}`}
        className="group flex flex-col gap-1 outline-none"
        onKeyDown={handleKeyDown}
        onClick={handleClick}
        data-testid="runs-cal-grid"
      >
        {weeks.map((week) => (
          <div key={week[0].iso} role="row" className="grid grid-cols-7 gap-1">
            {week.map((cell) => (
              <DayCell
                key={cell.iso}
                id={`${idPrefix}-${cell.iso}`}
                cell={cell}
                entry={byDate.get(cell.iso)}
                enabled={selectable(cell.iso)}
                selected={cell.iso === date}
                atCursor={cursor === cell.iso}
                now={now}
                maxSpend={maxSpend}
              />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

MonthGrid.propTypes = {
  gridRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  label: PropTypes.shape({ month: PropTypes.string, year: PropTypes.oneOfType([PropTypes.number, PropTypes.string]) }).isRequired,
  cells: PropTypes.arrayOf(PropTypes.shape({ iso: PropTypes.string.isRequired, col: PropTypes.number })).isRequired,
  cursor: PropTypes.string.isRequired,
  date: PropTypes.string.isRequired,
  selectable: PropTypes.func.isRequired,
  byDate: PropTypes.instanceOf(Map).isRequired,
  maxSpend: PropTypes.number.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  onPick: PropTypes.func.isRequired,
  onCursorChange: PropTypes.func.isRequired,
  onCursorMove: PropTypes.func.isRequired,
};

/**
 * The Day view's calendar (runs-deep-dive-plan.md F2): a <b>disclosure</b>, never a dialog (no {@code role="dialog"}
 * or {@code aria-modal}: the Data layout and the Map's foreign-modal rules would count one). The date button opens it
 * as a labelled region under the date bar (a 330px popover on desktop, inline and full width on a phone).
 *
 * <p>One month, Monday first, six weeks. Each day shows its number, a 3px spend bar (the day's spend against the
 * month's largest) and an amber dot when something on it needs attention; today has a ring, the selected day is
 * filled, and days after today or before the earliest day are disabled. The grid is one focusable
 * {@code role="grid"} with an active-descendant cursor (the Travel days pattern): arrows move a day or a week,
 * PageUp and PageDown a month, Home and End to the ends of the week, Enter and Space pick. Every handled key calls
 * {@code preventDefault}, so the Day view's own Left, Right and T never also fire.
 *
 * <p>Esc closes it first (a capture listener that stops the event, so the open panel's Esc never sees it), as does an
 * outside press, a pick, and the Operations pane going hidden.
 *
 * @param {object} props
 * @param {string} props.id the region's id (the date button's {@code aria-controls})
 * @param {string} props.date the selected day
 * @param {string} props.today the UK today
 * @param {string|null} [props.earliestDay] the earliest selectable day
 * @param {(iso: string) => void} props.onPick called with the picked day
 * @param {(restoreFocus: boolean) => void} props.onClose closes the calendar; true when focus should go back to the button
 * @param {{current: HTMLElement|null}} props.anchorRef the date button, so pressing it is not an outside press
 */
export default function DayCalendar({ id, date, today, earliestDay = null, onPick, onClose, anchorRef }) {
  const rootRef = useRef(null);
  const gridRef = useRef(null);
  const { viewMonth, cursor, setCursor, moveTo } = useCalendarCursor({ date, today, earliestDay });
  const now = new Date();
  const month = monthKey(viewMonth);
  const calendar = useRunCalendar(month, true);
  const byDate = useMemo(
    () => new Map((calendar.data?.days ?? []).map((day) => [day.date, day])),
    [calendar.data],
  );
  const maxSpend = Number(calendar.data?.maxSpendGbp ?? 0);
  const cells = monthCells(viewMonth, now);
  const label = monthLabel(viewMonth);
  const minMonth = monthOf(earliestDay ?? date);
  const maxMonth = monthOf(today);
  const canGoBack = monthIndex(viewMonth) > monthIndex(minMonth);
  const canGoForward = monthIndex(viewMonth) < monthIndex(maxMonth);

  const selectable = (iso) => iso <= today && (earliestDay == null || iso >= earliestDay);

  // Focus the grid when the calendar opens, so the keys work at once.
  useEffect(() => {
    gridRef.current?.focus({ preventScroll: true });
  }, []);

  useCalendarDismiss({ rootRef, anchorRef, onClose });

  return (
    <div
      ref={rootRef}
      id={id}
      role="region"
      aria-label="Choose a day"
      className="rounded-xl border border-line bg-surface p-3 shadow-[0_12px_32px_color-mix(in_srgb,var(--color-shade)_50%,transparent)] max-[639px]:shadow-none max-[639px]:w-full max-[639px]:basis-full min-[640px]:absolute min-[640px]:left-0 min-[640px]:top-full min-[640px]:z-20 min-[640px]:mt-2 min-[640px]:w-[330px]"
      data-testid="runs-calendar"
    >
      <MonthNav
        label={label}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onStep={(delta) => moveTo(addMonthsClamped(cursor, delta))}
      />
      <MonthGrid
        gridRef={gridRef}
        label={label}
        cells={cells}
        cursor={cursor}
        date={date}
        selectable={selectable}
        byDate={byDate}
        maxSpend={maxSpend}
        now={now}
        onPick={onPick}
        onCursorChange={setCursor}
        onCursorMove={moveTo}
      />
      <MonthStatus calendar={calendar} />
      <CalendarFoot onJumpToday={() => onPick(today)} />
    </div>
  );
}

DayCalendar.propTypes = {
  id: PropTypes.string.isRequired,
  date: PropTypes.string.isRequired,
  today: PropTypes.string.isRequired,
  earliestDay: PropTypes.string,
  onPick: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  anchorRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};
