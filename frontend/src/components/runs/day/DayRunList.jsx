import PropTypes from 'prop-types';
import StatusDot from '../../data/StatusDot.jsx';
import { Chip, ChipDivider, ChipGroup, ChipRow } from '../../data/Chips.jsx';
import ExternalCallsTable from './ExternalCallsTable.jsx';
import { noteToneClass, runStatusView } from '../../../utils/runStatus.js';
import { formatClockUk } from '../../../utils/runsView.js';
import {
  FILTER_CHIPS, formatClockSecondsUk, formatGbp, formatUsd, isCycleType, rowCostIsOpen, rowCostText,
  rowDurationText, rowMatchesFilter, rowStartText, typeStyle,
} from '../../../utils/runsDay.js';

/** The row's grid: start, run, [duration, [cost,]] status, widening with the list column (container queries, F9). */
const ROW_GRID = 'grid grid-cols-[52px_minmax(0,1fr)_92px] items-start gap-x-3 max-[639px]:grid-cols-[44px_minmax(0,1fr)_76px] max-[639px]:gap-x-2 @min-[600px]:grid-cols-[62px_minmax(0,1fr)_110px_92px] @min-[900px]:grid-cols-[62px_minmax(0,1fr)_110px_72px_92px]';

/** A row of the facts line: a label and its mono value. */
function Fact({ label, children, testId }) {
  return (
    <div className="inline-flex items-baseline gap-1.5" data-testid={testId}>
      <dt className="text-ink-2">{label}</dt>
      <dd className="tabular-nums font-medium text-ink">{children}</dd>
    </div>
  );
}

Fact.propTypes = { label: PropTypes.string.isRequired, children: PropTypes.node.isRequired, testId: PropTypes.string.isRequired };

/** The expanded row's facts, by what the row is: finished (or running) facts, or a scheduled row's expectations. */
function RowFacts({ row }) {
  const facts = row.facts ?? {};
  if (row.status === 'SCHEDULED') {
    return (
      <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-row" data-testid={`runs-day-facts-${row.id}`}>
        <Fact label="Expected start" testId="runs-fact-expected-start">
          {row.estimated ? '~' : ''}{formatClockUk(facts.expectedStart ?? row.startedAt)}
        </Fact>
        <Fact label="Expected finish" testId="runs-fact-expected-finish">
          {facts.expectedFinish ? `~${formatClockUk(facts.expectedFinish)}` : '—'}
        </Fact>
        <div className="text-ink-2" data-testid="runs-fact-estimate-note">Estimate: median of last 30 runs</div>
      </dl>
    );
  }
  const cost = row.costGbp != null ? `${formatGbp(row.costGbp)} · ${formatUsd(row.costUsd)}` : '—';
  return (
    <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-row" data-testid={`runs-day-facts-${row.id}`}>
      <Fact label="Started" testId="runs-fact-started">{formatClockSecondsUk(facts.startedAt ?? row.startedAt)}</Fact>
      {facts.finishedAt && <Fact label="Finished" testId="runs-fact-finished">{formatClockSecondsUk(facts.finishedAt)}</Fact>}
      <Fact label="Cost" testId="runs-fact-cost">{rowCostIsOpen(row) ? `${cost} so far` : cost}</Fact>
      {facts.fasterThanPercent != null && (
        <Fact label="Speed" testId="runs-fact-speed">faster than {facts.fasterThanPercent}% of last 30</Fact>
      )}
      {facts.batches != null && (
        <Fact label="Batches" testId="runs-fact-batches">
          {facts.batches} {'·'} {facts.requests ?? 0} requests
        </Fact>
      )}
      {facts.answersReadyAt && (
        <Fact label="Answers ready" testId="runs-fact-answers-ready">{formatClockUk(facts.answersReadyAt)}</Fact>
      )}
    </dl>
  );
}

RowFacts.propTypes = { row: PropTypes.object.isRequired };

/** The panel a row's "Open run detail" opens, or null when the row has none (a Sky eval, a scheduled fire). */
function detailTarget(row) {
  if (row.kind === 'CYCLE' && row.cycleId != null) return { href: `#manage/runs/cycle/${row.cycleId}` };
  if (row.kind === 'JOB' && row.jobRunId != null) return { href: `#manage/runs/job/${row.jobRunId}` };
  return null;
}

/** The Run cell: the type's swatch and name, then the subline, the note and the narrow-column duration and cost. */
function RowName({ row, duration, cost }) {
  const scheduled = row.status === 'SCHEDULED';
  const dim = scheduled ? 'text-ink-2' : 'text-ink';
  return (
    <span className="min-w-0">
      <span className="flex min-w-0 items-center gap-2 max-[639px]:flex-wrap">
        <span className={`size-2 shrink-0 rounded-[2px] ${typeStyle(row.type).swatch}`} aria-hidden="true" />
        {isCycleType(row.type) && (
          <span
            className="shrink-0 rounded-sm border border-edge px-1.5 py-px tabular-nums text-kicker text-ink-2"
            data-testid={`runs-day-cycle-tag-${row.id}`}
          >
            Cycle
          </span>
        )}
        <span
          className={`truncate max-[639px]:min-w-0 max-[639px]:max-w-full ${scheduled ? 'font-normal' : 'font-medium'} ${dim}`}
          title={row.name}
          data-testid={`runs-day-name-${row.id}`}
        >
          {row.name}
        </span>
      </span>
      {row.subline && (
        <span className="block truncate text-xs text-ink-2" data-testid={`runs-day-subline-${row.id}`}>
          {row.subline}
        </span>
      )}
      {row.note && (
        <span
          className={`block min-w-0 line-clamp-2 break-words [overflow-wrap:anywhere] text-xs ${noteToneClass(row.noteTone)}`}
          title={row.note}
          data-testid={`runs-day-note-${row.id}`}
        >
          {row.note}
        </span>
      )}
      <span className="mt-0.5 block tabular-nums text-meta text-ink-2 @min-[600px]:hidden" data-testid={`runs-day-compact-${row.id}`}>
        {[duration, cost].filter((part) => part !== '—').join(' · ')}
      </span>
    </span>
  );
}

RowName.propTypes = {
  row: PropTypes.object.isRequired,
  duration: PropTypes.string.isRequired,
  cost: PropTypes.string.isRequired,
};

/** The open row's facts, its link to the run's panel and its external calls (fetched when this mounts). */
function RowDetail({ row, onOpenDetail }) {
  const scheduled = row.status === 'SCHEDULED';
  const target = detailTarget(row);
  return (
    <div
      id={`runs-day-detail-${row.id}`}
      role="region"
      aria-labelledby={`runs-day-row-btn-${row.id}`}
      className="flex flex-col gap-2 px-3 pb-3 pl-[76px] max-[639px]:pl-3 @max-[480px]:pl-3"
      data-testid={`runs-day-detail-${row.id}`}
    >
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <RowFacts row={row} />
        {target && (
          <a
            href={target.href}
            className="ml-auto text-row text-tide hover:underline focus-visible:outline-2 focus-visible:outline-focus max-[639px]:flex max-[639px]:min-h-11 max-[639px]:items-center"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button > 0) return;
              event.preventDefault();
              onOpenDetail(row);
            }}
            data-testid={`runs-row-${row.id}`}
          >
            Open run detail {'›'}
          </a>
        )}
      </div>
      {!scheduled && <ExternalCallsTable runId={row.id} logged={row.kind !== 'SKY_EVAL'} />}
    </div>
  );
}

RowDetail.propTypes = { row: PropTypes.object.isRequired, onOpenDetail: PropTypes.func.isRequired };

/** One row: the toggle button, and under it, when open, the facts, the detail link and the external calls. */
function DayRow({ row, open, selected, onToggle, onOpenDetail }) {
  const status = runStatusView(row.status);
  const duration = rowDurationText(row);
  const cost = rowCostText(row);
  return (
    <li
      className={`border-l-2 border-t border-t-line first:border-t-0 ${open ? 'border-l-on bg-chip' : 'border-l-transparent'}`}
      data-testid={`runs-day-item-${row.id}`}
    >
      <button
        type="button"
        id={`runs-day-row-btn-${row.id}`}
        className={`${ROW_GRID} w-full cursor-pointer px-3 py-2.5 text-left transition-colors hover:bg-wash/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-[639px]:min-h-11`}
        aria-expanded={open}
        aria-controls={`runs-day-detail-${row.id}`}
        aria-current={selected ? 'true' : undefined}
        onClick={() => onToggle(row.id)}
        data-testid={`runs-day-row-${row.id}`}
        data-status={row.status}
        data-type={row.type}
      >
        <span className="pt-0.5 tabular-nums text-row text-ink-2" data-testid={`runs-day-start-${row.id}`}>
          {rowStartText(row)}
        </span>
        <RowName row={row} duration={duration} cost={cost} />
        <span className="hidden text-right @min-[600px]:block" data-testid={`runs-day-duration-${row.id}`}>
          <span className="tabular-nums text-row text-ink-2">{duration}</span>
          {row.slow && (
            <span className="block tabular-nums text-kicker text-caution" data-testid={`runs-day-slow-${row.id}`}>
              slow {'·'} top 10%
            </span>
          )}
        </span>
        <span className="hidden text-right @min-[900px]:block" data-testid={`runs-day-cost-${row.id}`}>
          <span className="tabular-nums text-row text-ink-2">{cost}</span>
          {rowCostIsOpen(row) && <span className="block tabular-nums text-kicker text-ink-2">so far</span>}
        </span>
        <span className="pt-0.5">
          <StatusDot tone={status.tone} halo={status.halo} hollow={status.hollow} tintText testId={`runs-day-status-${row.id}`}>
            {status.label}
          </StatusDot>
        </span>
      </button>
      {open && <RowDetail row={row} onOpenDetail={onOpenDetail} />}
    </li>
  );
}

DayRow.propTypes = {
  row: PropTypes.object.isRequired,
  open: PropTypes.bool.isRequired,
  selected: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  onOpenDetail: PropTypes.func.isRequired,
};

/** A group of rows under its own heading, as a list labelled by that heading (not a header row inside one list). */
function RowGroup({ id, testId, heading, rows, renderRow }) {
  return (
    <section aria-labelledby={id} className="border-t border-line first:border-t-0">
      <h4
        id={id}
        className="bg-bg/30 px-3 py-1.5 text-kicker font-semibold text-ink-2"
        data-testid={testId}
      >
        {heading}
      </h4>
      <ul>{rows.map(renderRow)}</ul>
    </section>
  );
}

RowGroup.propTypes = {
  id: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
  heading: PropTypes.node.isRequired,
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  renderRow: PropTypes.func.isRequired,
};

/** The type chips and the Need attention chip, with the day's served counts. */
function DayFilterChips({ counts, filter, onFilterChange }) {
  return (
    <ChipRow testId="runs-chips">
      <ChipGroup label="Type">
        {FILTER_CHIPS.map((chip) => (
          <Chip
            key={chip.key}
            label={chip.label}
            count={counts[chip.countKey]}
            on={filter === chip.key}
            onClick={() => onFilterChange(chip.key)}
            testId={`runs-chip-${chip.key}`}
          />
        ))}
      </ChipGroup>
      <ChipDivider />
      <ChipGroup label="Status">
        <Chip
          label="Need attention"
          count={counts.ATTENTION}
          on={filter === 'attention'}
          onClick={() => onFilterChange(filter === 'attention' ? 'all' : 'attention')}
          testId="runs-chip-attention"
        />
      </ChipGroup>
    </ChipRow>
  );
}

DayFilterChips.propTypes = {
  counts: PropTypes.object.isRequired,
  filter: PropTypes.string.isRequired,
  onFilterChange: PropTypes.func.isRequired,
};

/** The column names over the rows; the rows themselves name what they hold. */
function ColumnHeader() {
  return (
    <div
      className={`${ROW_GRID} mt-3 border-b border-line px-3 pb-1.5 text-kicker text-ink-3 font-semibold`}
      aria-hidden="true"
    >
      <span>Start</span>
      <span>Run</span>
      <span className="hidden text-right @min-[600px]:block">Duration</span>
      <span className="hidden text-right @min-[900px]:block">Cost</span>
      <span>Status</span>
    </div>
  );
}

/**
 * The Day view's run card (the handoff's "Run list card"): the filter chips with the day's served counts, the column
 * header, and the rows in time order. On today the rows split into FINISHED and STILL TO RUN TODAY (times after a
 * cycle are estimates, the {@code ~}); a past day is one list. A row is one button: it toggles open (one at a time,
 * {@code aria-expanded}) to its facts, an "Open run detail" link to the existing panel, and its external calls. Rows hold
 * no other control. The columns follow the list column's width (container queries): Cost goes under 900px and Duration
 * under 600px, where a compact line under the name carries them.
 *
 * @param {object} props
 * @param {object} props.day the served {@code RunDayResponse}
 * @param {string} props.filter the chip key ({@code all}, {@code cycles}, ... {@code attention})
 * @param {(filter: string) => void} props.onFilterChange sets the chip
 * @param {string|null} props.openId the expanded row's id
 * @param {(id: string) => void} props.onToggle expands or collapses a row
 * @param {string|null} [props.selectedKey] the row whose panel is open ({@code cycle-12})
 * @param {(row: object) => void} props.onOpenDetail opens a row's panel
 */
export default function DayRunList({ day, filter, onFilterChange, openId, onToggle, selectedKey = null, onOpenDetail }) {
  const counts = day.filterCounts ?? {};
  const rows = day.runs.filter((row) => rowMatchesFilter(row, filter));
  const finished = rows.filter((row) => row.status !== 'SCHEDULED');
  const upcoming = rows.filter((row) => row.status === 'SCHEDULED');
  const renderRow = (row) => (
    <DayRow
      key={row.id}
      row={row}
      open={openId === row.id}
      selected={selectedKey === row.id}
      onToggle={onToggle}
      onOpenDetail={onOpenDetail}
    />
  );

  let body;
  if (day.runs.length === 0) {
    // A day with only CI runs has no app runs; the prompt test runs are listed in their own section after this card.
    const ciOnly = (day.promptTestRuns?.length ?? 0) > 0;
    body = (
      <p className="py-6 text-center text-sm text-ink-2" data-testid="runs-day-empty">
        {ciOnly ? 'No app runs on this day.' : 'No runs on this day.'}
      </p>
    );
  } else if (rows.length === 0) {
    body = (
      <p className="py-6 text-center text-sm text-ink-2" data-testid="runs-day-filter-empty">
        No runs match this filter.{' '}
        <button
          type="button"
          className="underline hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
          onClick={() => onFilterChange('all')}
          data-testid="runs-day-filter-clear"
        >
          Show all
        </button>
      </p>
    );
  } else if (day.isToday) {
    body = (
      <div>
        {finished.length > 0 && (
          <RowGroup
            id="runs-day-heading-finished"
            testId="runs-day-group-finished"
            heading={<>Finished {'·'} {finished.length}</>}
            rows={finished}
            renderRow={renderRow}
          />
        )}
        {upcoming.length > 0 && (
          <RowGroup
            id="runs-day-heading-upcoming"
            testId="runs-day-group-upcoming"
            heading={<>Still to run today {'·'} {upcoming.length} {'·'} times after a cycle are estimates</>}
            rows={upcoming}
            renderRow={renderRow}
          />
        )}
      </div>
    );
  } else {
    body = <ul>{rows.map(renderRow)}</ul>;
  }

  return (
    <section className="@container rounded-xl border border-line bg-surface p-4 max-[639px]:px-3" data-testid="runs-day-list">
      <DayFilterChips counts={counts} filter={filter} onFilterChange={onFilterChange} />
      <ColumnHeader />
      {body}
    </section>
  );
}

DayRunList.propTypes = {
  day: PropTypes.object.isRequired,
  filter: PropTypes.string.isRequired,
  onFilterChange: PropTypes.func.isRequired,
  openId: PropTypes.string,
  onToggle: PropTypes.func.isRequired,
  selectedKey: PropTypes.string,
  onOpenDetail: PropTypes.func.isRequired,
};
