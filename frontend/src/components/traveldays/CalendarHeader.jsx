import PropTypes from 'prop-types';
import { shiftMonth, monthLabel, monthOf, sameMonth } from '../../utils/travelDays.js';

/** The header's three buttons: a 28px tile (44px on a phone), muted until hovered. */
const NAV_BUTTON = 'h-7 rounded-ctl bg-chip text-row text-ink-2 transition-colors '
  + 'enabled:cursor-pointer enabled:hover:bg-wash/8 enabled:hover:text-ink disabled:opacity-40 '
  + 'focus-visible:outline-2 focus-visible:outline-focus max-[639px]:min-h-11';

/**
 * The calendar's month title with Today, previous and next. Today puts the cursor on today; paging drops the cursor.
 *
 * @param {object} props
 * @param {{year: number, month0: number}} props.viewMonth the month shown
 * @param {string} props.today today's ISO date
 * @param {(month: {year: number, month0: number}) => void} props.onViewMonthChange pages the month
 * @param {(iso: string|null) => void} props.onCursor moves or drops the cursor
 */
export default function CalendarHeader({ viewMonth, today, onViewMonthChange, onCursor }) {
  const label = monthLabel(viewMonth);
  const todayMonth = monthOf(today);
  return (
    <div className="mb-2 flex min-h-8 items-center justify-between gap-2">
      <h3 className="text-ctl font-medium text-ink" data-testid="travel-calendar-month">
        {label.month} <span className="text-ink-3">{label.year}</span>
      </h3>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={`${NAV_BUTTON} px-2.5`}
          disabled={sameMonth(todayMonth, viewMonth)}
          onClick={() => { onViewMonthChange(todayMonth); onCursor(today); }}
          data-testid="travel-calendar-today"
        >
          Today
        </button>
        <button
          type="button"
          className={`${NAV_BUTTON} w-7 text-read max-[639px]:min-w-11`}
          aria-label="Previous month"
          onClick={() => { onViewMonthChange(shiftMonth(viewMonth, -1)); onCursor(null); }}
          data-testid="travel-calendar-prev"
        >
          {'‹'}
        </button>
        <button
          type="button"
          className={`${NAV_BUTTON} w-7 text-read max-[639px]:min-w-11`}
          aria-label="Next month"
          onClick={() => { onViewMonthChange(shiftMonth(viewMonth, 1)); onCursor(null); }}
          data-testid="travel-calendar-next"
        >
          {'›'}
        </button>
      </div>
    </div>
  );
}

CalendarHeader.propTypes = {
  viewMonth: PropTypes.shape({ year: PropTypes.number, month0: PropTypes.number }).isRequired,
  today: PropTypes.string.isRequired,
  onViewMonthChange: PropTypes.func.isRequired,
  onCursor: PropTypes.func.isRequired,
};
