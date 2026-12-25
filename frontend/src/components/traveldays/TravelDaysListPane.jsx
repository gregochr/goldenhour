import PropTypes from 'prop-types';
import DataGrid from '../data/DataGrid.jsx';
import ErrorBanner from '../shared/ErrorBanner.jsx';
import TravelDaysCalendar from './TravelDaysCalendar.jsx';
import {
  groupRanges, isPastRange, lengthText, rangeText, whenText,
} from '../../utils/travelDays.js';

/** The grid's columns (plan §5.6): Range (the note under it), Length, and When as the secondary column. */
function columns(now) {
  return [
    {
      key: 'range',
      header: 'Range',
      width: '2fr',
      card: 'title',
      cell: (range) => (
        <>
          <span className="block font-medium" data-testid={`travel-range-${range.id}`}>{rangeText(range, now)}</span>
          {range.note && (
            <span className="block truncate text-xs text-ink-2" title={range.note}>{range.note}</span>
          )}
        </>
      ),
    },
    {
      key: 'length',
      header: 'Length',
      width: '.7fr',
      card: 'status',
      cell: (range) => (
        <span className="tabular-nums text-row" data-testid={`travel-length-${range.id}`}>
          {lengthText(range.startDate, range.endDate)}
        </span>
      ),
    },
    {
      key: 'when',
      header: 'When',
      width: '.8fr',
      secondary: true,
      cell: (range) => (
        <span className="text-xs text-ink-2" data-testid={`travel-when-${range.id}`}>
          {whenText(range, now)}
        </span>
      ),
    },
    {
      key: 'card-when',
      card: 'summary',
      cardOnly: true,
      cell: (range) => (
        <span className="block truncate text-xs text-ink-2">{whenText(range, now)}</span>
      ),
    },
  ];
}

/** A row's accessible name, reading the whole row: "Mon 2 Nov → Wed 4 Nov, 3 days, In 2 days, London — work". */
function rowLabel(range, now) {
  return [rangeText(range, now), lengthText(range.startDate, range.endDate), whenText(range, now), range.note]
    .filter(Boolean).join(', ');
}

/**
 * The grid's rows: each non-empty group's head, then its ranges when the group is open.
 *
 * @param {{upcoming: Array<object>, past: Array<object>}} groups the ranges, split and ordered
 * @param {{upcoming: boolean, past: boolean}} groupOpen which groups are expanded
 * @param {(id: 'upcoming'|'past') => void} onToggleGroup expands or collapses a group
 * @returns {Array<object>} the rows
 */
function groupedRows({ upcoming, past }, groupOpen, onToggleGroup) {
  const rows = [];
  if (upcoming.length > 0) {
    rows.push({
      groupHeader: true,
      id: 'upcoming',
      label: `Upcoming \u00b7 ${upcoming.length}`,
      expanded: groupOpen.upcoming,
      onToggle: () => onToggleGroup('upcoming'),
    });
    if (groupOpen.upcoming) rows.push(...upcoming);
  }
  if (past.length > 0) {
    rows.push({
      groupHeader: true,
      id: 'past',
      label: `Past \u00b7 ${past.length}`,
      expanded: groupOpen.past,
      onToggle: () => onToggleGroup('past'),
    });
    if (groupOpen.past) rows.push(...past);
  }
  return rows;
}

/**
 * The Travel days list pane (runs-redesign-plan.md §5.6): the header ("Travel days", "{n} upcoming", Add range), the
 * intro, the month calendar and the ranges as a grid with a group row "Upcoming · {n}" (open) and "Past · {n}"
 * (collapsed until pressed). Rows hold no controls; a row opens its range panel.
 *
 * @param {object} props
 * @param {Array<object>} props.ranges every served range, past included
 * @param {boolean} props.loading true until the first answer
 * @param {string|null} props.error the load error, if any
 * @param {string[]} [props.notices] refusals that no panel or draft bar is left to show
 * @param {Date} props.now the real clock
 * @param {number|null} props.selectedId the open range's id
 * @param {{upcoming: boolean, past: boolean}} props.groupOpen which groups are expanded (Past starts collapsed)
 * @param {(id: 'upcoming'|'past') => void} props.onToggleGroup expands or collapses a group
 * @param {(range: object) => void} props.onSelect called when a row (or an away day) is activated
 * @param {() => void} props.onAdd opens the Add panel
 * @param {object} props.calendar the calendar's own props (see {@link TravelDaysCalendar}), less the ranges, the
 *   clock and the selection this pane already holds
 */
export default function TravelDaysListPane({
  ranges, loading, error = null, notices = [], now, selectedId = null, groupOpen, onToggleGroup, onSelect, onAdd, calendar,
}) {
  const { upcoming, past } = groupRanges(ranges, now);
  const rows = groupedRows({ upcoming, past }, groupOpen, onToggleGroup);

  // A failed first load says so in the banner and claims nothing else: no count, no calendar of "free" days.
  const showFacts = !loading && !(ranges.length === 0 && error);

  let body;
  if (loading) {
    body = (
      <p className="animate-pulse text-sm text-ink-3 motion-reduce:animate-none" data-testid="travel-loading">
        Loading travel days{'…'}
      </p>
    );
  } else if (ranges.length === 0 && error) {
    // A failed first load says so in the banner; "No travel days set" would be a claim the server never made.
    body = null;
  } else if (ranges.length === 0) {
    body = (
      <p className="py-6 text-center text-sm text-ink-2" data-testid="travel-day-empty">
        No travel days set. Every date is forecast.
      </p>
    );
  } else {
    body = (
      <DataGrid
        columns={columns(now)}
        rows={rows}
        getRowId={(range) => range.id}
        getRowLabel={(range) => rowLabel(range, now)}
        selectedId={selectedId}
        onSelect={onSelect}
        isOff={(range) => isPastRange(range, now)}
        testIdPrefix="travel-days"
      />
    );
  }

  return (
    <div className="@container flex flex-col gap-4 p-4 max-[639px]:px-[14px] max-[639px]:py-3" data-testid="travel-list-pane">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2
            className="text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-focus"
            data-testid="travel-heading"
          >
            Travel days
          </h2>
          {showFacts && (
            <span className="tabular-nums text-meta text-ink-3" data-testid="travel-meta">
              {upcoming.length} upcoming
            </span>
          )}
        </div>
        <button
          type="button"
          className="btn-secondary max-[639px]:min-h-11"
          onClick={onAdd}
          data-testid="travel-day-add-open"
        >
          Add range
        </button>
      </div>

      <p className="text-xs text-ink-2" data-testid="travel-intro">
        The overnight batch skips forecasts for days you&apos;re away. Start and end dates are both included.
      </p>

      <ErrorBanner message={error} data-testid="travel-error" />

      {notices.length > 0 && (
        <div role="alert" className="flex flex-col gap-2">
          {notices.map((notice) => (
            <ErrorBanner key={notice} message={notice} data-testid="travel-notice" />
          ))}
        </div>
      )}

      {showFacts && (
        <TravelDaysCalendar ranges={ranges} now={now} selectedId={selectedId} {...calendar} />
      )}

      {body}
    </div>
  );
}

TravelDaysListPane.propTypes = {
  ranges: PropTypes.arrayOf(PropTypes.object).isRequired,
  loading: PropTypes.bool.isRequired,
  error: PropTypes.string,
  notices: PropTypes.arrayOf(PropTypes.string),
  now: PropTypes.instanceOf(Date).isRequired,
  selectedId: PropTypes.number,
  groupOpen: PropTypes.shape({ upcoming: PropTypes.bool, past: PropTypes.bool }).isRequired,
  onToggleGroup: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
  onAdd: PropTypes.func.isRequired,
  calendar: PropTypes.shape({
    viewMonth: PropTypes.shape({ year: PropTypes.number, month0: PropTypes.number }).isRequired,
    onViewMonthChange: PropTypes.func.isRequired,
    draft: PropTypes.shape({ start: PropTypes.string, end: PropTypes.string }),
    onDraftChange: PropTypes.func.isRequired,
    addOpen: PropTypes.bool.isRequired,
    onSelectRange: PropTypes.func.isRequired,
    onAddDraft: PropTypes.func.isRequired,
    draftSaving: PropTypes.bool,
    draftError: PropTypes.string,
    focusRequest: PropTypes.shape({ iso: PropTypes.string, seq: PropTypes.number }),
  }).isRequired,
};
