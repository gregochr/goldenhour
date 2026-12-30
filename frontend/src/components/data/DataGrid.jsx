import PropTypes from 'prop-types';
import Chevron from '../shared/Chevron.jsx';

/** The header label: 10px sentence case, ink-3 (ink-2 when it is the sorted column). */
const HEADER_LABEL = 'text-kicker font-semibold ';

/** The shared column-position classes of a cell and its header cell. */
function columnClass(column) {
  if (column.cardOnly) {
    const place = column.card === 'status'
      ? '@max-[540px]:order-2 @max-[540px]:justify-self-end'
      : '@max-[540px]:order-3 @max-[540px]:col-span-2';
    return `hidden @max-[540px]:block ${place}`;
  }
  if (column.card === 'title') return `@max-[540px]:order-1 ${column.secondary ? '@max-[820px]:hidden' : ''}`;
  // A normal column may also fill a card line (Users: Role rides line 1, Sub-regions is line 2). It stays shown in
  // card mode, so it must not be secondary: a secondary column drops at 820px, which is before cards begin.
  if (column.card === 'status') return '@max-[540px]:order-2 @max-[540px]:justify-self-end';
  if (column.card === 'summary') return '@max-[540px]:order-3 @max-[540px]:col-span-2';
  return `@max-[540px]:hidden ${column.secondary ? '@max-[820px]:hidden' : ''}`;
}

/** The grid-template-columns of the columns that show: all of them, or only the non-secondary ones. */
function template(columns, lean) {
  return columns
    .filter((c) => !c.cardOnly && !(lean && c.secondary))
    .map((c) => `minmax(${c.minWidth ?? '0'},${c.width ?? '1fr'})`)
    .join(' ');
}

/** The grid's track classes, shared by the header and every row. */
const rowGrid = 'grid grid-cols-(--data-cols) items-center gap-x-3 @max-[820px]:grid-cols-(--data-cols-lean) @max-[540px]:grid-cols-[minmax(0,1fr)_auto]';

/** The header row: one cell per column that shows outside card mode, a sort button where the column sorts. */
function GridHeader({ columns, gridVars, sort = undefined, onSort = undefined, testIdPrefix }) {
  return (
    <div
      className={`${rowGrid} border-b border-line px-3 pb-2 @max-[540px]:hidden`}
      style={gridVars}
      data-testid={`${testIdPrefix}-header`}
    >
      {columns.filter((c) => !c.cardOnly).map((column) => {
        const sorted = sort != null && column.sortKey != null && sort.key === column.sortKey;
        const tone = sorted ? 'text-ink-2' : 'text-ink-3';
        return (
          <div
            key={column.key}
            className={`min-w-0 ${columnClass(column)}`}
          >
            {column.sortKey != null && onSort ? (
              <button
                type="button"
                className={`${HEADER_LABEL} ${tone} cursor-pointer whitespace-nowrap phone:min-h-11 phone:min-w-11 phone:text-left hover:text-ink focus-visible:outline-2 focus-visible:outline-focus`}
                aria-label={sorted ? `${column.header}, sorted ${sort.dir === 'asc' ? 'ascending' : 'descending'}` : undefined}
                onClick={() => onSort(column.sortKey)}
                data-testid={`${testIdPrefix}-sort-${column.sortKey}`}
              >
                {column.header}
                {sorted ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
              </button>
            ) : (
              <span className={`${HEADER_LABEL} ${tone}`}>{column.header}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

GridHeader.propTypes = {
  columns: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    header: PropTypes.string,
    secondary: PropTypes.bool,
    sortKey: PropTypes.string,
    card: PropTypes.oneOf(['title', 'status', 'summary']),
    cardOnly: PropTypes.bool,
  })).isRequired,
  gridVars: PropTypes.object.isRequired,
  sort: PropTypes.shape({ key: PropTypes.string, dir: PropTypes.oneOf(['asc', 'desc']) }),
  onSort: PropTypes.func,
  testIdPrefix: PropTypes.string.isRequired,
};

/** A plain group heading (the Scheduler's schedule-type groups): not a control, so it is not focusable. */
function GroupHeading({ row, testIdPrefix }) {
  return (
    <div
      role="heading"
      aria-level={3}
      className="flex min-h-9 w-full items-baseline gap-2 border-b border-line/60 px-3 py-2 text-kicker text-ink-3 @max-[540px]:px-1 font-semibold"
      data-testid={`${testIdPrefix}-group-${row.id}`}
    >
      <span>{row.label}</span>
      {row.count != null && (
        <>
          <span aria-hidden="true">{'·'}</span>
          <span className="font-semibold text-ink-2">{row.count}</span>
        </>
      )}
      {row.subtitle && <span className="normal-case tracking-normal text-ink-3">{row.subtitle}</span>}
    </div>
  );
}

GroupHeading.propTypes = {
  row: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    label: PropTypes.string,
    count: PropTypes.number,
    subtitle: PropTypes.string,
  }).isRequired,
  testIdPrefix: PropTypes.string.isRequired,
};

/** A group header that opens and closes: one full-width disclosure button between the rows. */
function GroupToggle({ row, testIdPrefix }) {
  return (
    <button
      type="button"
      aria-expanded={row.expanded}
      onClick={row.onToggle}
      className="flex min-h-9 w-full cursor-pointer items-center gap-2 border-b border-line/60 px-3 py-2 text-left text-kicker text-ink-3 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus @max-[540px]:min-h-11 @max-[540px]:px-1 font-semibold"
      data-testid={`${testIdPrefix}-group-${row.id}`}
    >
      <Chevron open={row.expanded} variant="tree" />
      {row.label}
    </button>
  );
}

GroupToggle.propTypes = {
  row: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    label: PropTypes.string,
    expanded: PropTypes.bool,
    onToggle: PropTypes.func.isRequired,
  }).isRequired,
  testIdPrefix: PropTypes.string.isRequired,
};

/**
 * The Data tabs' list: a CSS grid (not a {@code <table>}, so a row can collapse into a card) inside a Tailwind
 * {@code @container}, so it reflows whether the panel or the viewport narrowed it:
 * <ul>
 *   <li>wider than 820px: every column;
 *   <li>820px and under: columns marked {@code secondary} drop;
 *   <li>540px and under: each row becomes a two-line card (line 1 the {@code card: 'title'} column and the
 *       {@code card: 'status'} cell on the right, line 2 the {@code card: 'summary'} cell) and the header hides.
 * </ul>
 * Cards take their cells two ways. A column with {@code cardOnly: true} is shown only in card mode, so a value that
 * is a secondary column on a wide list (Waiting) can still ride the card's right edge. A normal column with
 * {@code card: 'status'} or {@code 'summary'} is shown in both modes, in its own place in the wide list and on its
 * card line (it must not be {@code secondary}, because secondary columns are gone by the time cards begin).
 *
 * <p>Rows are {@code role="button"} with {@code tabIndex=0}; Enter and Space open them; each carries an
 * {@code aria-label} reading the row. ⚠️ A row holds <b>no</b> interactive element (no button, link, input or
 * select) because the whole row is the target, and nested controls inside a button are invalid and unreachable by
 * keyboard. A grid of button rows is not an ARIA table, so no table roles are used.
 *
 * @param {object} props
 * @param {Array<object>} props.columns the columns, in order:
 *   {@code {key, header, width ('2fr'), secondary, sortKey, card ('title'|'status'|'summary'), cardOnly, cell(row)}}
 * @param {Array<object>} props.rows the rows to show (already filtered, sorted and paged)
 * @param {(row: object) => (string|number)} props.getRowId the row's id
 * @param {(row: object) => string} props.getRowLabel the row's accessible name, reading the whole row
 * @param {string|number|null} [props.selectedId] the row whose panel is open
 * @param {(row: object) => void} props.onSelect called when a row is activated
 * @param {(row: object) => boolean} [props.isSelectable] false for a row that opens nothing (Tides: statistics with no
 *   matching location). Such a row is plain: no {@code role="button"}, not focusable, no pointer cursor or hover tint,
 *   and it never calls {@code onSelect}. Defaults to every row opening.
 * @param {(row: object) => boolean} [props.isOff] true for a row drawn in the quiet ink (a switched-off item)
 * @param {{key: string, dir: 'asc'|'desc'}} [props.sort] the current sort, for the header's arrow and the sort button's accessible name
 * @param {(sortKey: string) => void} [props.onSort] called when a sortable header is pressed
 * <p>A row may instead be a <b>group header</b>, {@code {groupHeader: true, id, label, expanded, onToggle}}: one
 * full-width disclosure {@code <button aria-expanded>} (a caption and a chevron) between the rows, test id
 * {@code {prefix}-group-{id}}. It is not a row: not selectable, not passed to {@code getRowId}, {@code getRowLabel}
 * or {@code onSelect}. The caller decides where it sits and whether the rows under it are in {@code rows} (Regions:
 * the "Off" group, collapsed by default, so its rows are simply left out). A group header with no {@code onToggle} is
 * a plain, non-focusable heading instead, with an optional {@code count} and {@code subtitle} (the Scheduler's
 * schedule-type groups). A column may set {@code minWidth} ({@code '260px'}), the floor of its track (default 0).
 *
 * @param {string} props.testIdPrefix the grid's test id; rows are {@code {prefix}-row-{id}}
 */
export default function DataGrid({
  columns, rows, getRowId, getRowLabel, selectedId = null, onSelect, isSelectable = undefined, isOff = undefined, sort = undefined,
  onSort = undefined, testIdPrefix,
}) {
  const gridVars = { '--data-cols': template(columns, false), '--data-cols-lean': template(columns, true) };

  function onRowKeyDown(event, row) {
    // A key from inside the row (there is nothing to focus there today) must not also open it.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(row);
    }
  }

  return (
    <div className="@container" data-testid={testIdPrefix}>
      <GridHeader columns={columns} gridVars={gridVars} sort={sort} onSort={onSort} testIdPrefix={testIdPrefix} />
      {rows.map((row) => {
        if (row.groupHeader === true && !row.onToggle) {
          return <GroupHeading key={`group-${row.id}`} row={row} testIdPrefix={testIdPrefix} />;
        }
        if (row.groupHeader === true) {
          return <GroupToggle key={`group-${row.id}`} row={row} testIdPrefix={testIdPrefix} />;
        }
        const id = getRowId(row);
        const selected = id === selectedId;
        const off = isOff ? isOff(row) : false;
        const openable = isSelectable ? isSelectable(row) : true;
        const tone = off ? 'text-ink-3' : 'text-ink';
        const rowBase = `${rowGrid} border-b border-line/60 px-3 py-2.5 text-ctl last:border-b-0 @max-[540px]:min-h-[60px] @max-[540px]:gap-y-1 @max-[540px]:px-1 @max-[540px]:py-3`;
        const interaction = openable
          ? 'cursor-pointer transition-colors hover:bg-[color-mix(in_srgb,var(--color-ink)_3%,transparent)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus'
          : '';
        const selectedTint = selected && openable ? 'bg-[color-mix(in_srgb,var(--color-ink)_6%,transparent)] shadow-[inset_2px_0_0_var(--color-ink)]' : '';
        return (
          <div
            key={id}
            {...(openable ? {
              role: 'button',
              tabIndex: 0,
              'aria-label': getRowLabel(row),
              'aria-current': selected ? 'true' : undefined,
              onClick: () => onSelect(row),
              onKeyDown: (e) => onRowKeyDown(e, row),
            } : {})}
            style={gridVars}
            className={`${rowBase} ${interaction} ${selectedTint} ${tone}`}
            data-testid={`${testIdPrefix}-row-${id}`}
          >
            {columns.map((column) => (
              <div key={column.key} className={`min-w-0 ${columnClass(column)}`} data-testid={`${testIdPrefix}-cell-${column.key}-${id}`}>
                {column.cell(row)}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

DataGrid.propTypes = {
  columns: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    header: PropTypes.string,
    width: PropTypes.string,
    minWidth: PropTypes.string,
    secondary: PropTypes.bool,
    sortKey: PropTypes.string,
    card: PropTypes.oneOf(['title', 'status', 'summary']),
    cardOnly: PropTypes.bool,
    cell: PropTypes.func.isRequired,
  })).isRequired,
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  getRowId: PropTypes.func.isRequired,
  getRowLabel: PropTypes.func.isRequired,
  selectedId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onSelect: PropTypes.func.isRequired,
  isSelectable: PropTypes.func,
  isOff: PropTypes.func,
  sort: PropTypes.shape({ key: PropTypes.string, dir: PropTypes.oneOf(['asc', 'desc']) }),
  onSort: PropTypes.func,
  testIdPrefix: PropTypes.string.isRequired,
};
