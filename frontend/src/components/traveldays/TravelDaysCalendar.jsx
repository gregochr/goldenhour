import { useId, useRef } from 'react';
import PropTypes from 'prop-types';
import CalendarGrid, { CalendarWeeks } from './CalendarGrid.jsx';
import CalendarHeader from './CalendarHeader.jsx';
import DraftBar from './DraftBar.jsx';
import useCalendarCursor from '../../hooks/useCalendarCursor.js';
import useDragDraft from '../../hooks/useDragDraft.js';
import { ukDateStr } from '../../utils/mapDates.js';
import {
  dateForKey, draftOverlaps, draftSpan, draftText, monthCells, monthLabel,
} from '../../utils/travelDays.js';

/** One day of the key: a swatch and its words. */
function KeyItem({ swatch, children }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`size-3 rounded-[3px] ${swatch}`} aria-hidden="true" />
      {children}
    </span>
  );
}

KeyItem.propTypes = { swatch: PropTypes.string.isRequired, children: PropTypes.node.isRequired };

/** The key under the calendar, with the hint the grid is described by. */
function CalendarKey({ hintId }) {
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-row text-ink-3" data-testid="travel-calendar-key">
      <KeyItem swatch="bg-tide/55">Away {'·'} no forecasts</KeyItem>
      <KeyItem swatch="bg-chip inset-ring-[1.5px] inset-ring-ink">Today</KeyItem>
      <span id={hintId} className="ml-auto tabular-nums text-meta" data-testid="travel-calendar-hint">
        <span className="hidden pointer-fine:inline">Drag across days to add a range</span>
        <span className="hidden pointer-coarse:inline">Tap two days to add a range</span>
      </span>
    </p>
  );
}

CalendarKey.propTypes = { hintId: PropTypes.string.isRequired };

/**
 * The Travel days month calendar (travel-days-calendar-plan.md, runs-redesign-plan.md §5.6): one month, always six
 * weeks, paged with the header's arrows. Away days of one range join into a bar along each week row; a press on one
 * opens its range. A press on a free day starts a draft: with a mouse or pen drag across the days, on touch tap two
 * days, from the keyboard Enter on two days. A completed draft shows a bar under the grid (Clear, Add range), or, with
 * the Add panel open, fills it.
 *
 * <p>It is one focusable {@code role="grid"} with an active-descendant cursor, so focus never leaves it while the
 * month, the selection or the draft change. Its own state is only the cursor and the drag in progress.
 *
 * @param {object} props
 * @param {Array<object>} props.ranges every served range, past included
 * @param {Date} props.now the real clock (Operations never follows Rewind)
 * @param {{year: number, month0: number}} props.viewMonth the month shown
 * @param {(month: {year: number, month0: number}) => void} props.onViewMonthChange pages the month
 * @param {number|null} props.selectedId the open range's id
 * @param {{start: string, end: string|null}|null} props.draft the draft, or null
 * @param {(draft: {start: string, end: string|null}|null) => void} props.onDraftChange sets or clears the draft
 * @param {boolean} props.addOpen whether the Add panel is open (a draft then fills it and shows no bar)
 * @param {(range: object, iso: string) => void} props.onSelectRange called when an away day is pressed
 * @param {() => void} props.onAddDraft the bar's Add range
 * @param {boolean} [props.draftSaving] whether the bar's Add range is in flight (drafting is then ignored)
 * @param {boolean} [props.addHeld] whether an add sent by an earlier view is still to be read back (only the bar waits)
 * @param {string} [props.draftError] the refusal to show under the bar
 * @param {{iso: string, seq: number}|null} [props.focusRequest] a request to focus the grid with the cursor on a day
 */
export default function TravelDaysCalendar({
  ranges, now, viewMonth, onViewMonthChange, selectedId = null, draft = null, onDraftChange, addOpen,
  onSelectRange, onAddDraft, draftSaving = false, addHeld = false,
  draftError = '', focusRequest = null,
}) {
  const idPrefix = useId();
  const gridRef = useRef(null);

  const today = ukDateStr(now);
  const cells = monthCells(viewMonth, now);
  const label = monthLabel(viewMonth);
  const {
    cursor, setFocusDate, moveTo, defaultCursor, handleFocus,
  } = useCalendarCursor({
    viewMonth, onViewMonthChange, cells, today, focusRequest, gridRef,
  });
  const { drag, activate, cancelDraft, handlers } = useDragDraft({
    gridRef, ranges, draft, draftSaving, onDraftChange, onSelectRange, onCursor: setFocusDate,
  });

  // The span painted as the draft: the drag in progress, else the committed draft.
  const span = draftSpan(drag ? { start: drag.start, end: drag.current } : draft);
  const barSpan = addOpen ? null : draftSpan(draft);
  const overlaps = draftOverlaps(ranges, barSpan);
  const barText = barSpan ? draftText(barSpan, now) : null;

  function handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const from = cursor ?? defaultCursor();
    const next = dateForKey(event.key, from, { today, cells });
    if (next) {
      event.preventDefault();
      moveTo(next);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setFocusDate(from);
      activate(from);
    } else if (event.key === 'Escape' && cancelDraft()) {
      event.preventDefault();
    }
  }

  let draftSentence = '';
  if (barText) {
    draftSentence = barSpan.end ? `Draft ${barText.dates}, ${barText.detail}` : `Draft from ${barText.dates}, ${barText.detail}`;
  }

  return (
    <div className="max-w-[520px] max-[639px]:max-w-none" data-testid="travel-calendar">
      <CalendarHeader viewMonth={viewMonth} today={today} onViewMonthChange={onViewMonthChange} onCursor={setFocusDate} />
      <CalendarGrid
        gridRef={gridRef}
        idPrefix={idPrefix}
        label={`${label.month} ${label.year}`}
        cursor={cursor}
        handlers={{ ...handlers, onKeyDown: handleKeyDown, onFocus: handleFocus }}
      >
        <CalendarWeeks
          cells={cells}
          ranges={ranges}
          now={now}
          selectedId={selectedId}
          span={span}
          cursor={cursor}
          idPrefix={idPrefix}
        />
      </CalendarGrid>
      <span className="sr-only" aria-live="polite" data-testid="travel-calendar-live">
        <span>{label.month} {label.year}</span>
        <span>{draftSentence}</span>
      </span>

      {barSpan && barText && (
        <DraftBar
          span={barSpan}
          text={barText}
          overlaps={overlaps}
          saving={draftSaving || addHeld}
          error={draftError}
          onClear={() => onDraftChange(null)}
          onAdd={onAddDraft}
        />
      )}

      <CalendarKey hintId={`${idPrefix}-hint`} />
    </div>
  );
}

TravelDaysCalendar.propTypes = {
  ranges: PropTypes.arrayOf(PropTypes.object).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  viewMonth: PropTypes.shape({ year: PropTypes.number, month0: PropTypes.number }).isRequired,
  onViewMonthChange: PropTypes.func.isRequired,
  selectedId: PropTypes.number,
  draft: PropTypes.shape({ start: PropTypes.string, end: PropTypes.string }),
  onDraftChange: PropTypes.func.isRequired,
  addOpen: PropTypes.bool.isRequired,
  onSelectRange: PropTypes.func.isRequired,
  onAddDraft: PropTypes.func.isRequired,
  draftSaving: PropTypes.bool,
  addHeld: PropTypes.bool,
  draftError: PropTypes.string,
  focusRequest: PropTypes.shape({ iso: PropTypes.string, seq: PropTypes.number }),
};
