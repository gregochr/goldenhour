import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, createEvent } from '@testing-library/react';
import DataGrid from '../components/data/DataGrid.jsx';

/** Pins DataGrid's exact markup, node identity and handler calls, so it can be cut into pieces unseen. */

const cell = (field) => function draw(row) {
  return <span>{row[field]}</span>;
};

const COLUMNS = [
  { key: 'name', header: 'Name', width: '2fr', card: 'title', sortKey: 'name', cell: cell('name') },
  { key: 'email', header: 'Email', card: 'title', secondary: true, cell: cell('name') },
  { key: 'role', header: 'Role', card: 'status', sortKey: 'role', cell: cell('role') },
  { key: 'subs', header: 'Subs', card: 'summary', cell: cell('note') },
  { key: 'note', header: 'Note', secondary: true, sortKey: 'note', cell: cell('note') },
  { key: 'plain', header: 'Plain', cell: cell('note') },
  { key: 'waiting', header: 'Waiting', card: 'status', cardOnly: true, cell: cell('role') },
  { key: 'summary', header: 'Summary', card: 'summary', cardOnly: true, cell: cell('note') },
];

const A = { id: 1, name: 'Alnmouth', role: 'Admin', note: 'n1' };
const B = { id: 2, name: 'Bamburgh', role: 'Lite', note: 'n2' };
const HEADING = { groupHeader: true, id: 'cron', label: 'Cron', count: 0, subtitle: 'fixed times' };
const toggle = (expanded, onToggle) => ({ groupHeader: true, id: 'off', label: 'Off · 1', expanded, onToggle });

const ROW_GRID = 'grid grid-cols-(--data-cols) items-center gap-x-3 @max-[820px]:grid-cols-(--data-cols-lean) @max-[540px]:grid-cols-[minmax(0,1fr)_auto]';
const ROW_BASE = `${ROW_GRID} border-b border-line/60 px-3 py-2.5 text-ctl last:border-b-0 @max-[540px]:min-h-[60px] @max-[540px]:gap-y-1 @max-[540px]:px-1 @max-[540px]:py-3`;
const OPENABLE = 'cursor-pointer transition-colors hover:bg-[color-mix(in_srgb,var(--color-ink)_3%,transparent)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus';
const SELECTED = 'bg-[color-mix(in_srgb,var(--color-ink)_6%,transparent)] shadow-[inset_2px_0_0_var(--color-ink)]';
const LABEL = 'text-kicker font-semibold ';
const SORT_BUTTON = 'cursor-pointer whitespace-nowrap phone:min-h-11 phone:min-w-11 phone:text-left hover:text-ink focus-visible:outline-2 focus-visible:outline-focus';
const HEADING_CLASS = 'flex min-h-9 w-full items-baseline gap-2 border-b border-line/60 px-3 py-2 text-kicker text-ink-3 @max-[540px]:px-1 font-semibold';
const TOGGLE_CLASS = 'flex min-h-9 w-full cursor-pointer items-center gap-2 border-b border-line/60 px-3 py-2 text-left text-kicker text-ink-3 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus @max-[540px]:min-h-11 @max-[540px]:px-1 font-semibold';

const COLUMN_CLASSES = {
  name: 'min-w-0 @max-[540px]:order-1 ',
  email: 'min-w-0 @max-[540px]:order-1 @max-[820px]:hidden',
  role: 'min-w-0 @max-[540px]:order-2 @max-[540px]:justify-self-end',
  subs: 'min-w-0 @max-[540px]:order-3 @max-[540px]:col-span-2',
  note: 'min-w-0 @max-[540px]:hidden @max-[820px]:hidden',
  plain: 'min-w-0 @max-[540px]:hidden ',
  waiting: 'min-w-0 hidden @max-[540px]:block @max-[540px]:order-2 @max-[540px]:justify-self-end',
  summary: 'min-w-0 hidden @max-[540px]:block @max-[540px]:order-3 @max-[540px]:col-span-2',
};

const gridProps = (over = {}) => ({
  columns: COLUMNS,
  rows: [A, B],
  getRowId: (row) => row.id,
  getRowLabel: (row) => `${row.name}, ${row.role}`,
  onSelect: vi.fn(),
  testIdPrefix: 'grid',
  ...over,
});

const renderGrid = (over) => {
  const props = gridProps(over);
  const view = render(<DataGrid {...props} />);
  return { ...view, props, rerenderGrid: (next) => view.rerender(<DataGrid {...props} {...next} />) };
};

const nodes = () => [...screen.getByTestId('grid').children];

describe('DataGrid header', () => {
  it('is the first child, with the row grid and both templates, and one cell per non-card-only column', () => {
    renderGrid();
    const header = nodes()[0];
    expect(header).toBe(screen.getByTestId('grid-header'));
    expect(header.className).toBe(`${ROW_GRID} border-b border-line px-3 pb-2 @max-[540px]:hidden`);
    expect(header.getAttribute('style')).toBe(screen.getByTestId('grid-row-1').getAttribute('style'));
    expect([...header.children].map((c) => c.className)).toEqual(
      ['name', 'email', 'role', 'subs', 'note', 'plain'].map((key) => COLUMN_CLASSES[key]),
    );
    expect(header.textContent).toBe('NameEmailRoleSubsNotePlain');
  });

  it('draws the sorted column in ink-2 and the others in ink-3, as buttons where they sort', () => {
    renderGrid({ sort: { key: 'role', dir: 'desc' }, onSort: vi.fn() });
    const sorted = screen.getByTestId('grid-sort-role');
    expect(sorted.className).toBe(`${LABEL} text-ink-2 ${SORT_BUTTON}`);
    expect(sorted).toHaveAttribute('type', 'button');
    expect(sorted.textContent).toBe('Role ↓');
    const other = screen.getByTestId('grid-sort-name');
    expect(other.className).toBe(`${LABEL} text-ink-3 ${SORT_BUTTON}`);
    expect(other).not.toHaveAttribute('aria-label');
    expect(other.textContent).toBe('Name');
    const plain = screen.getByText('Plain');
    expect(plain.tagName).toBe('SPAN');
    expect(plain.className).toBe(`${LABEL} text-ink-3`);
  });

  it('keeps the sorted tone on a plain label when there is no sort handler', () => {
    renderGrid({ sort: { key: 'name', dir: 'asc' } });
    const label = screen.getByTestId('grid-header').firstChild.firstChild;
    expect(label.tagName).toBe('SPAN');
    expect(label.className).toBe(`${LABEL} text-ink-2`);
    expect(label.textContent).toBe('Name');
  });

  it('keeps the same sort button, with focus on it, when the sort changes', () => {
    const onSort = vi.fn();
    const { rerenderGrid } = renderGrid({ sort: { key: 'name', dir: 'asc' }, onSort });
    const button = screen.getByTestId('grid-sort-role');
    button.focus();
    fireEvent.click(button);
    rerenderGrid({ onSort, sort: { key: 'role', dir: 'asc' } });
    expect(screen.getByTestId('grid-sort-role')).toBe(button);
    expect(button).toHaveFocus();
    expect(onSort).toHaveBeenCalledExactlyOnceWith('role');
  });
});

describe('DataGrid rows', () => {
  it('draws each cell in column order with its classes', () => {
    renderGrid();
    const row = screen.getByTestId('grid-row-1');
    expect([...row.children].map((c) => [c.dataset.testid, c.className])).toEqual(
      COLUMNS.map((column) => [`grid-cell-${column.key}-1`, COLUMN_CLASSES[column.key]]),
    );
  });

  it('gives an openable row, a selected one, an off one and a plain one their exact classes', () => {
    renderGrid({
      rows: [A, B, { ...A, id: 3 }, { ...B, id: 4 }],
      selectedId: 2,
      isOff: (row) => row.id === 3,
      isSelectable: (row) => row.id !== 4,
    });
    const classOf = (id) => screen.getByTestId(`grid-row-${id}`).className;
    expect(classOf(1)).toBe(`${ROW_BASE} ${OPENABLE}  text-ink`);
    expect(classOf(2)).toBe(`${ROW_BASE} ${OPENABLE} ${SELECTED} text-ink`);
    expect(classOf(3)).toBe(`${ROW_BASE} ${OPENABLE}  text-ink-3`);
    expect(classOf(4)).toBe(`${ROW_BASE}   text-ink`);
  });

  it('keeps each row node, and focus, when the rows are reordered or one is removed', () => {
    const { rerenderGrid } = renderGrid();
    const second = screen.getByTestId('grid-row-2');
    second.focus();
    rerenderGrid({ rows: [B, A] });
    expect(screen.getByTestId('grid-row-2')).toBe(second);
    rerenderGrid({ rows: [B] });
    expect(screen.getByTestId('grid-row-2')).toBe(second);
    expect(second).toHaveFocus();
  });

  it('keeps the same row nodes as the selection moves between them', () => {
    const { rerenderGrid } = renderGrid({ selectedId: 1 });
    const before = [screen.getByTestId('grid-row-1'), screen.getByTestId('grid-row-2')];
    rerenderGrid({ selectedId: 2 });
    expect(screen.getByTestId('grid-row-1')).toBe(before[0]);
    expect(screen.getByTestId('grid-row-2')).toBe(before[1]);
  });

  it('calls the latest onSelect with the latest row object', () => {
    const { rerenderGrid } = renderGrid();
    const onSelect = vi.fn();
    const renamed = { ...A, name: 'Amble' };
    rerenderGrid({ rows: [renamed], onSelect });
    fireEvent.click(screen.getByTestId('grid-row-1'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toBe(renamed);
  });

  it('ignores a key from inside a row, and leaves the default action of other keys alone', () => {
    const { props } = renderGrid();
    fireEvent.keyDown(screen.getByTestId('grid-cell-name-1'), { key: 'Enter' });
    const tab = createEvent.keyDown(screen.getByTestId('grid-row-1'), { key: 'Tab' });
    fireEvent(screen.getByTestId('grid-row-1'), tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(props.onSelect).not.toHaveBeenCalled();
  });
});

describe('DataGrid group rows', () => {
  it('draws a plain heading with a zero count and its subtitle, and no style or row call', () => {
    const getRowId = vi.fn((row) => row.id);
    const isOff = vi.fn(() => false);
    const isSelectable = vi.fn(() => true);
    renderGrid({ rows: [HEADING, A], getRowId, isOff, isSelectable });
    const heading = screen.getByTestId('grid-group-cron');
    expect(nodes()[1]).toBe(heading);
    expect(heading.className).toBe(HEADING_CLASS);
    expect(heading).toHaveAttribute('role', 'heading');
    expect(heading).toHaveAttribute('aria-level', '3');
    expect(heading).not.toHaveAttribute('style');
    expect([...heading.children].map((c) => [c.textContent, c.className, c.getAttribute('aria-hidden')])).toEqual([
      ['Cron', '', null],
      ['·', '', 'true'],
      ['0', 'font-semibold text-ink-2', null],
      ['fixed times', 'normal-case tracking-normal text-ink-3', null],
    ]);
    for (const spy of [getRowId, isOff, isSelectable]) {
      expect(spy).not.toHaveBeenCalledWith(HEADING);
    }
  });

  it('leaves out the count and the subtitle a heading does not have', () => {
    renderGrid({ rows: [{ groupHeader: true, id: 'cron', label: 'Cron' }, A] });
    expect(screen.getByTestId('grid-group-cron').innerHTML).toBe('<span>Cron</span>');
  });

  it('draws the toggle with its classes, a chevron then the label, and no style', () => {
    renderGrid({ rows: [A, toggle(false, vi.fn())] });
    const button = screen.getByTestId('grid-group-off');
    expect(nodes()[2]).toBe(button);
    expect(button.className).toBe(TOGGLE_CLASS);
    expect(button).toHaveAttribute('type', 'button');
    expect(button).not.toHaveAttribute('style');
    expect(button.firstChild.tagName).toBe('svg');
    expect(button.lastChild.nodeType).toBe(Node.TEXT_NODE);
    expect(button.textContent).toBe('Off · 1');
  });

  it('keeps the same toggle node, with focus, as it opens and as rows move around it', () => {
    const onToggle = vi.fn();
    const { rerenderGrid } = renderGrid({ rows: [A, toggle(false, onToggle)] });
    const button = screen.getByTestId('grid-group-off');
    button.focus();
    fireEvent.click(button);
    rerenderGrid({ rows: [A, B, toggle(true, onToggle), { ...B, id: 9 }] });
    expect(screen.getByTestId('grid-group-off')).toBe(button);
    rerenderGrid({ rows: [toggle(true, onToggle)] });
    expect(screen.getByTestId('grid-group-off')).toBe(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps the same heading node when a row is added above it', () => {
    const { rerenderGrid } = renderGrid({ rows: [HEADING, A] });
    const heading = screen.getByTestId('grid-group-cron');
    rerenderGrid({ rows: [B, HEADING, A] });
    expect(screen.getByTestId('grid-group-cron')).toBe(heading);
  });

  it('hands onToggle the click event itself', () => {
    const onToggle = vi.fn();
    renderGrid({ rows: [toggle(false, onToggle)] });
    fireEvent.click(screen.getByTestId('grid-group-off'));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle.mock.calls[0][0].type).toBe('click');
  });
});
