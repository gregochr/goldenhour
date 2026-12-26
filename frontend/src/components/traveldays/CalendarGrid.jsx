import PropTypes from 'prop-types';
import { cellClasses, cellLabel, joinFlags, rangeForDay } from '../../utils/travelDays.js';

/** The weekday heads, Monday first. */
const HEADS = [
  { key: 'mon', text: 'M' }, { key: 'tue', text: 'T' }, { key: 'wed', text: 'W' }, { key: 'thu', text: 'T' },
  { key: 'fri', text: 'F' }, { key: 'sat', text: 'S' }, { key: 'sun', text: 'S' },
];

/** One day: its look, its accessible name and the data the pointer handlers read. */
function DayCell({ cell, ranges, now, selectedId, span, cursor, idPrefix }) {
  const range = rangeForDay(ranges, cell.iso);
  const selected = range != null && range.id === selectedId;
  const inDraft = span != null && cell.iso >= span.start && cell.iso <= (span.end ?? span.start);
  const { joinLeft, joinRight } = joinFlags(ranges, cell.iso, cell.col);
  return (
    <div
      id={`${idPrefix}-${cell.iso}`}
      role="gridcell"
      aria-label={cellLabel(cell, range, now, { selected, inDraft })}
      aria-selected={selected ? 'true' : 'false'}
      aria-current={cell.isToday ? 'date' : undefined}
      className={cellClasses({
        away: range != null,
        selected,
        draft: inDraft,
        today: cell.isToday,
        past: cell.isPast,
        outside: !cell.inMonth,
        joinLeft,
        joinRight,
        cursor: cursor === cell.iso,
      })}
      data-date={cell.iso}
      data-testid={`travel-cell-${cell.iso}`}
      data-away={range ? 'true' : 'false'}
      data-selected={selected ? 'true' : 'false'}
      data-draft={inDraft ? 'true' : 'false'}
    >
      {cell.day}
    </div>
  );
}

DayCell.propTypes = {
  cell: PropTypes.shape({
    iso: PropTypes.string.isRequired,
    day: PropTypes.number.isRequired,
    col: PropTypes.number.isRequired,
    inMonth: PropTypes.bool.isRequired,
    isToday: PropTypes.bool.isRequired,
    isPast: PropTypes.bool.isRequired,
  }).isRequired,
  ranges: PropTypes.arrayOf(PropTypes.object).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  selectedId: PropTypes.number,
  span: PropTypes.shape({ start: PropTypes.string, end: PropTypes.string }),
  cursor: PropTypes.string,
  idPrefix: PropTypes.string.isRequired,
};

/**
 * The weeks of the grid: one row of seven {@link DayCell}s each.
 *
 * @param {object} props
 * @param {Array<object>} props.cells the month's cells in reading order
 * @param {Array<object>} props.ranges every served range
 * @param {Date} props.now the real clock
 * @param {number|null} props.selectedId the open range's id
 * @param {{start: string, end: string|null}|null} props.span the days painted as the draft
 * @param {string|null} props.cursor the active day
 * @param {string} props.idPrefix the calendar's id prefix
 */
export function CalendarWeeks({ cells, ranges, now, selectedId, span, cursor, idPrefix }) {
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  return weeks.map((week) => (
    <div key={week[0].iso} role="row" className="grid grid-cols-7 gap-[3px]">
      {week.map((cell) => (
        <DayCell
          key={cell.iso}
          cell={cell}
          ranges={ranges}
          now={now}
          selectedId={selectedId}
          span={span}
          cursor={cursor}
          idPrefix={idPrefix}
        />
      ))}
    </div>
  ));
}

CalendarWeeks.propTypes = {
  cells: PropTypes.arrayOf(PropTypes.object).isRequired,
  ranges: PropTypes.arrayOf(PropTypes.object).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  selectedId: PropTypes.number,
  span: PropTypes.shape({ start: PropTypes.string, end: PropTypes.string }),
  cursor: PropTypes.string,
  idPrefix: PropTypes.string.isRequired,
};

/**
 * The weekday heads and the focusable grid around the weeks. The pointer and key handlers are the grid's own: it is
 * the one focusable widget, the cells are not.
 *
 * @param {object} props
 * @param {{current: HTMLElement|null}} props.gridRef receives the grid element
 * @param {string} props.idPrefix the calendar's id prefix
 * @param {string} props.label the grid's accessible name, the month and year
 * @param {string|null} props.cursor the active day
 * @param {object} props.handlers the grid's event handlers
 * @param {import('react').ReactNode} props.children the weeks
 */
export default function CalendarGrid({ gridRef, idPrefix, label, cursor, handlers, children }) {
  return (
    <>
      <div className="mb-1 grid grid-cols-7 gap-[3px]" aria-hidden="true">
        {HEADS.map((head) => (
          <span key={head.key} className="text-center tabular-nums text-kicker text-ink-3">{head.text}</span>
        ))}
      </div>
      <div
        ref={gridRef}
        role="grid"
        tabIndex={0}
        aria-label={label}
        aria-multiselectable="true"
        aria-activedescendant={cursor ? `${idPrefix}-${cursor}` : undefined}
        aria-describedby={`${idPrefix}-hint`}
        className="group flex touch-manipulation flex-col gap-[3px] outline-none"
        {...handlers}
        data-testid="travel-calendar-grid"
      >
        {children}
      </div>
    </>
  );
}

CalendarGrid.propTypes = {
  gridRef: PropTypes.shape({ current: PropTypes.instanceOf(Element) }).isRequired,
  idPrefix: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  cursor: PropTypes.string,
  handlers: PropTypes.object.isRequired,
  children: PropTypes.node.isRequired,
};
