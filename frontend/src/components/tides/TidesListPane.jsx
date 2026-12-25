import { useMemo } from 'react';
import PropTypes from 'prop-types';
import { Chip, ChipDivider, ChipGroup, ChipRow, ChipSelect, SortChip } from '../data/Chips.jsx';
import { DataSearch, DataTools } from '../data/DataTools.jsx';
import NoMatch from '../data/NoMatch.jsx';
import PagedDataGrid from '../data/PagedDataGrid.jsx';
import TideRangeBar from '../data/TideRangeBar.jsx';
import usePagination from '../../hooks/usePagination.js';
import useSortAndFilter from '../../hooks/useSortAndFilter.js';
import { ALL_REGIONS } from '../../hooks/useTideFilters.js';
import {
  NO_VALUE, TIDE_SORT_ACCESSORS, fmtCount, fmtMetres, fmtPercent, isThin, numOrNull,
} from '../../utils/tideAdmin.js';

/** The columns a header can sort by, for the sort chip a card-mode list shows in their place. */
const SORT_OPTIONS = [
  { key: 'name', label: 'Location' },
  { key: 'avgRange', label: 'Avg range' },
  { key: 'p95High', label: 'P95 high' },
  { key: 'spring', label: 'Spring' },
  { key: 'dataPoints', label: 'Readings' },
];

/** A row's id; module-level so the grid's props stay stable. */
const rowId = (row) => row.id;

/** A row that matches a location opens a panel; a statistics entry with none opens nothing. */
const canOpen = (row) => row.locationId != null;

/** A metres figure with its unit (the card line and the row's spoken name), or an em dash. */
function metresText(val) {
  const text = fmtMetres(val);
  return text === NO_VALUE ? text : `${text} m`;
}

/** The accessible name of a row: who, where, the average range, the P95 high, the spring share and the readings. */
function rowLabel(row) {
  const s = row.stats;
  return [
    row.name,
    row.subRegion,
    `average range ${metresText(s.avgRangeMetres)}`,
    `P95 high ${metresText(s.p95HighMetres)}`,
    `spring ${fmtPercent(s.springTideFrequency)}`,
    s.dataPoints == null ? null : `${fmtCount(s.dataPoints)} readings${isThin(row) ? ', thin data' : ''}`,
  ].filter(Boolean).join(', ');
}

/** The Range cell: the bar for a row's numbers. */
function RangeCell({ row }) {
  const s = row.stats;
  return (
    <TideRangeBar
      minLow={numOrNull(s.minLowMetres)}
      avgLow={numOrNull(s.avgLowMetres)}
      avgHigh={numOrNull(s.avgHighMetres)}
      maxHigh={numOrNull(s.maxHighMetres)}
      p95High={numOrNull(s.p95HighMetres)}
      testId={`tide-bar-${row.id}`}
    />
  );
}

RangeCell.propTypes = { row: PropTypes.object.isRequired };

/** The grid's columns: Spring and Readings are secondary; in a card the average range rides line 1 and the bar line 2. */
const COLUMNS = [
  {
    key: 'location',
    header: 'Location',
    width: '1.35fr',
    sortKey: 'name',
    card: 'title',
    cell: (row) => (
      <>
        <span className="block truncate font-medium" title={row.name}>{row.name}</span>
        {row.subRegion && (
          <span className="block truncate text-xs text-ink-2 @max-[540px]:hidden">{row.subRegion}</span>
        )}
      </>
    ),
  },
  {
    key: 'range',
    header: 'Range \u22123.5 \u00b7 0 \u00b7 +3.5',
    width: '1.6fr',
    card: 'summary',
    cell: (row) => <RangeCell row={row} />,
  },
  {
    key: 'avgRange',
    header: 'Avg range',
    width: '.6fr',
    sortKey: 'avgRange',
    cell: (row) => (
      <span className="tabular-nums text-row" data-testid={`tide-avg-range-${row.id}`}>
        {fmtMetres(row.stats.avgRangeMetres)}
      </span>
    ),
  },
  {
    key: 'p95High',
    header: 'P95 high',
    width: '.6fr',
    sortKey: 'p95High',
    cell: (row) => (
      <span className="tabular-nums text-row">{fmtMetres(row.stats.p95HighMetres)}</span>
    ),
  },
  {
    key: 'spring',
    header: 'Spring',
    width: '.55fr',
    sortKey: 'spring',
    secondary: true,
    cell: (row) => (
      <span className="tabular-nums text-row text-ink-2">{fmtPercent(row.stats.springTideFrequency)}</span>
    ),
  },
  {
    key: 'readings',
    header: 'Readings',
    width: '.6fr',
    sortKey: 'dataPoints',
    secondary: true,
    cell: (row) => (
      <span
        className={`tabular-nums text-row ${isThin(row) ? 'text-caution' : 'text-ink-2'}`}
        data-testid={`tide-readings-${row.id}`}
      >
        {fmtCount(row.stats.dataPoints)}
      </span>
    ),
  },
  {
    key: 'card-status',
    card: 'status',
    cardOnly: true,
    cell: (row) => <span className="tabular-nums text-row">{metresText(row.stats.avgRangeMetres)}</span>,
  },
];

/** The search, the Thin data and region chips, the sort chip a card list shows, and the range bar's key. */
function TidesTools({ filters, sort }) {
  const {
    query, setQuery, thinOnly, setThinOnly, region, setRegion, regionNames, scoped, thinCount,
  } = filters;
  return (
    <>
      <DataTools>
        <DataSearch value={query} onChange={setQuery} placeholder="Search location or sub-region" testId="tides-search" />
        <ChipRow>
          <ChipGroup label="Data">
            <Chip label="All" count={scoped.length} on={!thinOnly} onClick={() => setThinOnly(false)} testId="tides-chip-all" />
            <Chip label="Thin data" count={thinCount} on={thinOnly} onClick={() => setThinOnly(true)} testId="tides-chip-thin" />
          </ChipGroup>
          {regionNames.length > 0 && (
            <>
              <ChipDivider />
              <ChipSelect
                label="Region"
                value={region}
                options={[{ value: ALL_REGIONS, label: 'All regions' }, ...regionNames.map((n) => ({ value: n, label: n }))]}
                onChange={setRegion}
                on={region !== ALL_REGIONS}
                testId="tides-region"
              />
            </>
          )}
        </ChipRow>
        <SortChip
          options={SORT_OPTIONS}
          sortKey={sort.sortKey}
          sortDir={sort.sortDir}
          onChange={sort.setSort}
          testId="tides-sort-chip"
        />
      </DataTools>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-row text-ink-2" data-testid="tides-key">
        <li className="flex items-center gap-1.5">
          <span className="h-2 w-5 rounded-sm bg-tide/[.22]" aria-hidden="true" />
          Lowest low to highest high
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2 w-5 rounded-sm bg-tide/[.62]" aria-hidden="true" />
          Average low to average high
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-3.5 w-0.5 bg-topic-marker" aria-hidden="true" />
          P95 high
        </li>
      </ul>
    </>
  );
}

TidesTools.propTypes = {
  filters: PropTypes.object.isRequired,
  sort: PropTypes.object.isRequired,
};

/**
 * The Tides list on the shared Data grid: the header, the notice when the locations failed, the tools and key, and the
 * grid with its pagination. It reads the filters and the filtered set from {@code useTideFilters}; it owns only the
 * sort and the page.
 *
 * @param {object} props
 * @param {Array<object>} props.rows every joined row ({@code buildTideRows})
 * @param {object} props.filters the {@code useTideFilters} result
 * @param {boolean} props.locationsFailed the locations could not be read, so no row can open
 * @param {string|number|null} props.selectedId the row whose panel is open
 * @param {(locationId: number) => void} props.onSelect called with the location id of an activated row
 */
export default function TidesListPane({ rows, filters, locationsFailed, selectedId, onSelect }) {
  const sort = useSortAndFilter('name', 'asc', TIDE_SORT_ACCESSORS);
  const { filtered } = filters;
  const sorted = useMemo(() => sort.apply(filtered), [sort, filtered]);
  const { pageItems, ...pagination } = usePagination(sorted);

  let body;
  if (rows.length === 0) {
    body = (
      <p className="text-sm text-ink-3" data-testid="tides-empty">
        No coastal locations with tide data found.
      </p>
    );
  } else if (sorted.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-2 py-8 text-center" data-testid="tides-no-match">
        <NoMatch message="No locations match." onClear={filters.anyFilter ? filters.clearFilters : null} clearTestId="tides-clear-filters" />
      </div>
    );
  } else {
    body = (
      <div>
        <PagedDataGrid
          columns={COLUMNS}
          rows={pageItems}
          getRowId={rowId}
          getRowLabel={rowLabel}
          selectedId={selectedId}
          onSelect={(row) => onSelect(row.locationId)}
          isSelectable={canOpen}
          testIdPrefix="tides"
          sort={sort}
          pagination={pagination}
          totalItems={sorted.length}
        />
      </div>
    );
  }

  return (
    <div className="@container flex flex-col gap-4 p-4 max-[639px]:px-[14px] max-[639px]:py-3" data-testid="tides-list-pane">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">Tides</h2>
        <span className="tabular-nums text-meta text-ink-3" data-testid="tides-total">
          {rows.length} coastal location{rows.length === 1 ? '' : 's'} · heights in metres
        </span>
      </div>

      {locationsFailed && (
        <p className="text-xs text-ink-2" role="status" data-testid="tides-locations-failed">
          Couldn&apos;t load locations, so rows can&apos;t open.
        </p>
      )}

      {rows.length > 0 && <TidesTools filters={filters} sort={sort} />}

      {body}
    </div>
  );
}

TidesListPane.propTypes = {
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  filters: PropTypes.object.isRequired,
  locationsFailed: PropTypes.bool.isRequired,
  selectedId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onSelect: PropTypes.func.isRequired,
};
