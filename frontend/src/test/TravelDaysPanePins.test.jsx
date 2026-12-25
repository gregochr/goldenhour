import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import TravelRangePanel from '../components/traveldays/TravelRangePanel.jsx';
import TravelDaysListPane from '../components/traveldays/TravelDaysListPane.jsx';
import { cellClasses } from '../utils/travelDays.js';
import { LEEDS, LONDON, NOW } from './travelCalendarHarness.jsx';
import { deleteTravelDay } from '../api/travelDayApi';

vi.mock('../api/travelDayApi', () => ({
  fetchTravelDays: vi.fn(),
  addTravelDay: vi.fn(),
  updateTravelDay: vi.fn(),
  deleteTravelDay: vi.fn(),
}));

// The range panel's remove, the list pane's groups and the cell's classes, pinned before they are cut up.

/** A promise the test settles by hand. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const OTHER = { id: 2, startDate: '2026-11-10', endDate: '2026-11-10', note: null };

function panelProps(overrides = {}) {
  return {
    range: LONDON,
    now: NOW,
    editing: false,
    onEditStart: vi.fn(),
    onEditCancel: vi.fn(),
    onSaved: vi.fn(),
    onRemoved: vi.fn(),
    onClose: vi.fn(),
    onSavingChange: vi.fn(),
    ...overrides,
  };
}

const removeButton = (id = 1) => screen.getByTestId(`travel-day-delete-${id}`);

beforeEach(() => vi.clearAllMocks());

describe('TravelRangePanel: removing', () => {
  it('tells the view it is busy, sends one request however often pressed, then reports and lets go', async () => {
    const request = deferred();
    deleteTravelDay.mockReturnValue(request.promise);
    const calls = [];
    const props = panelProps({
      onSavingChange: vi.fn((saving) => calls.push(`saving ${saving}`)),
      onRemoved: vi.fn(() => calls.push('removed')),
    });
    render(<TravelRangePanel {...props} />);
    const button = removeButton();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveTextContent('Removing…');
    await act(async () => { request.resolve(); });
    expect(deleteTravelDay.mock.calls).toEqual([[1]]);
    expect(calls).toEqual(['saving true', 'removed', 'saving false']);
    expect(removeButton()).toBe(button);
    expect(button).not.toHaveAttribute('aria-disabled');
  });

  it('does not wait for onRemoved', async () => {
    deleteTravelDay.mockResolvedValue();
    const props = panelProps({ onRemoved: vi.fn(() => new Promise(() => {})) });
    render(<TravelRangePanel {...props} />);
    await act(async () => { fireEvent.click(removeButton()); });
    expect(props.onSavingChange.mock.calls).toEqual([[true], [false]]);
    expect(removeButton()).toHaveTextContent('Remove');
  });

  it('keeps the failure while the editor covers it, and clears it on the next press', async () => {
    deleteTravelDay.mockRejectedValueOnce(new Error('down'));
    const props = panelProps();
    const view = render(<TravelRangePanel {...props} />);
    await act(async () => { fireEvent.click(removeButton()); });
    view.rerender(<TravelRangePanel {...props} editing />);
    expect(screen.queryByTestId('travel-remove-error')).not.toBeInTheDocument();
    view.rerender(<TravelRangePanel {...props} />);
    expect(screen.getByTestId('travel-remove-error')).toHaveTextContent('Failed to remove travel range');
    deleteTravelDay.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(removeButton());
    expect(screen.queryByTestId('travel-remove-error')).not.toBeInTheDocument();
  });

  it('keeps the in-flight guard while the editor covers it', () => {
    deleteTravelDay.mockReturnValue(new Promise(() => {}));
    const props = panelProps();
    const view = render(<TravelRangePanel {...props} />);
    fireEvent.click(removeButton());
    view.rerender(<TravelRangePanel {...props} editing />);
    view.rerender(<TravelRangePanel {...props} />);
    expect(removeButton()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(removeButton());
    expect(deleteTravelDay).toHaveBeenCalledTimes(1);
  });

  it('never lands a late answer on another trip\'s panel', async () => {
    const request = deferred();
    deleteTravelDay.mockReturnValue(request.promise);
    const first = panelProps();
    const second = panelProps({ range: OTHER });
    const view = render(<TravelRangePanel key={1} {...first} />);
    fireEvent.click(removeButton());
    view.rerender(<TravelRangePanel key={2} {...second} />);
    await act(async () => { request.reject(new Error('down')); });
    expect(screen.queryByTestId('travel-remove-error')).not.toBeInTheDocument();
    expect(removeButton(2)).not.toHaveAttribute('aria-disabled');
    expect(second.onRemoved).not.toHaveBeenCalled();
    expect(second.onSavingChange).not.toHaveBeenCalled();
    expect(first.onSavingChange.mock.calls).toEqual([[true], [false]]);
  });

  it('labels the Remove section by its own words and links the edit button to onEditStart', () => {
    const props = panelProps();
    render(<TravelRangePanel {...props} />);
    const section = screen.getByTestId('travel-panel-remove-section');
    expect(document.getElementById(section.getAttribute('aria-labelledby'))).toHaveTextContent('Remove range');
    fireEvent.click(screen.getByTestId('travel-panel-edit'));
    expect(props.onEditStart).toHaveBeenCalledTimes(1);
  });
});

const PAST_EARLIER = { id: 5, startDate: '2026-10-01', endDate: '2026-10-02', note: null };
const LATER = { id: 6, startDate: '2026-12-01', endDate: '2026-12-01', note: null };

function paneProps(overrides = {}) {
  return {
    ranges: [LATER, LONDON, LEEDS, PAST_EARLIER],
    loading: false,
    now: NOW,
    groupOpen: { upcoming: true, past: true },
    onToggleGroup: vi.fn(),
    onSelect: vi.fn(),
    onAdd: vi.fn(),
    calendar: {
      viewMonth: { year: 2026, month0: 10 },
      onViewMonthChange: vi.fn(),
      onDraftChange: vi.fn(),
      addOpen: false,
      onSelectRange: vi.fn(),
      onAddDraft: vi.fn(),
    },
    ...overrides,
  };
}

/** The list's rows and group heads, in the order drawn. */
const listed = () => screen.getAllByTestId(/^travel-days-(row|group)-/).map((n) => n.dataset.testid);

describe('TravelDaysListPane: the groups', () => {
  it('lists Upcoming soonest first, then Past newest first, each under its counted head', () => {
    render(<TravelDaysListPane {...paneProps()} />);
    expect(listed()).toEqual([
      'travel-days-group-upcoming', 'travel-days-row-1', 'travel-days-row-6',
      'travel-days-group-past', 'travel-days-row-3', 'travel-days-row-5',
    ]);
    expect(screen.getByTestId('travel-days-group-upcoming')).toHaveTextContent('Upcoming · 2');
    expect(screen.getByTestId('travel-days-group-past')).toHaveTextContent('Past · 2');
    expect(screen.getByTestId('travel-meta')).toHaveTextContent('2 upcoming');
  });

  it.each([
    [{ upcoming: false, past: true }, ['travel-days-group-upcoming', 'travel-days-group-past', 'travel-days-row-3', 'travel-days-row-5']],
    [{ upcoming: true, past: false }, ['travel-days-group-upcoming', 'travel-days-row-1', 'travel-days-row-6', 'travel-days-group-past']],
  ])('leaves a closed group\'s rows out (%o)', (groupOpen, expected) => {
    render(<TravelDaysListPane {...paneProps({ groupOpen })} />);
    expect(listed()).toEqual(expected);
    expect(screen.getByTestId('travel-days-group-upcoming')).toHaveAttribute('aria-expanded', String(groupOpen.upcoming));
  });

  it('draws no head for an empty group and tells which one was pressed', () => {
    const props = paneProps({ ranges: [LONDON] });
    const view = render(<TravelDaysListPane {...props} />);
    expect(listed()).toEqual(['travel-days-group-upcoming', 'travel-days-row-1']);
    fireEvent.click(screen.getByTestId('travel-days-group-upcoming'));
    view.rerender(<TravelDaysListPane {...props} ranges={[LEEDS]} />);
    expect(listed()).toEqual(['travel-days-group-past', 'travel-days-row-3']);
    fireEvent.click(screen.getByTestId('travel-days-group-past'));
    expect(props.onToggleGroup.mock.calls).toEqual([['upcoming'], ['past']]);
  });

  it('keeps the head\'s node and focus when its group opens or closes', () => {
    const props = paneProps();
    const view = render(<TravelDaysListPane {...props} />);
    const head = screen.getByTestId('travel-days-group-past');
    head.focus();
    view.rerender(<TravelDaysListPane {...props} groupOpen={{ upcoming: false, past: false }} />);
    expect(screen.getByTestId('travel-days-group-past')).toBe(head);
    expect(head).toHaveFocus();
  });

  it('still lists the ranges kept from before a failed reload, with the calendar', () => {
    render(<TravelDaysListPane {...paneProps({ error: 'Failed to load travel days' })} />);
    expect(screen.getByTestId('travel-meta')).toBeInTheDocument();
    expect(screen.getByTestId('travel-calendar')).toBeInTheDocument();
    expect(screen.getByTestId('travel-days-row-1')).toBeInTheDocument();
  });

  it('claims nothing while loading', () => {
    render(<TravelDaysListPane {...paneProps({ loading: true })} />);
    expect(screen.getByTestId('travel-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('travel-meta')).not.toBeInTheDocument();
    expect(screen.queryByTestId('travel-calendar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('travel-days')).not.toBeInTheDocument();
  });
});

describe('cellClasses: the exact strings', () => {
  const FREE = {
    away: false, selected: false, draft: false, today: false, past: false, outside: false,
    joinLeft: false, joinRight: false, cursor: false,
  };
  const BASE = 'flex min-h-9 cursor-pointer select-none items-center justify-center tabular-nums text-row max-[639px]:min-h-11 '
    + 'rounded-l-ctl rounded-r-ctl';

  it.each([
    [{}, 'bg-chip text-ink-2 opacity-100 hover:bg-wash/8'],
    [{ past: true }, 'bg-chip text-ink-2 opacity-45 hover:bg-wash/8'],
    [{ outside: true }, 'bg-chip text-ink-2 opacity-35 hover:bg-wash/8'],
    [{ past: true, outside: true }, 'bg-chip text-ink-2 opacity-45 hover:bg-wash/8'],
    [{ today: true }, 'bg-chip text-ink opacity-100 inset-ring-[1.5px] inset-ring-ink hover:bg-wash/8'],
    [{ draft: true, today: true, past: true }, 'bg-tide/18 text-ink opacity-100 inset-ring-[1.5px] inset-ring-tide/90'],
    [{ draft: true, outside: true }, 'bg-tide/18 text-ink opacity-100 inset-ring-[1.5px] inset-ring-tide/90'],
    [{ away: true, past: true }, 'bg-tide/55 text-ink opacity-45'],
    [{ away: true, selected: true, today: true }, 'bg-tide/90 text-ink opacity-100 inset-ring-[1.5px] inset-ring-ink'],
  ])('%o', (state, rest) => {
    expect(cellClasses({ ...FREE, ...state })).toBe(`${BASE} ${rest}`);
  });
});
