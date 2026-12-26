import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import {
  LONDON, cellFor, cursorIso, grid, monthHeading, mountCalendar, press, requestFocus,
} from './travelCalendarHarness.jsx';

// The calendar's keyboard, its cursor and the focus requests, pinned before they move out of TravelDaysCalendar.

/** Mounts on the month of {@code iso} and puts the cursor there. */
function at(iso, extra = {}) {
  const calendar = mountCalendar({ month: iso, ...extra });
  requestFocus(calendar.rerender, iso, 1);
  return calendar;
}

const HEADING = {
  '2026-10': 'October 2026', '2026-11': 'November 2026', '2026-12': 'December 2026', '2027-01': 'January 2027',
  '2027-03': 'March 2027', '2027-04': 'April 2027', '2028-01': 'January 2028', '2028-02': 'February 2028',
  '2028-03': 'March 2028', '2027-10': 'October 2027', '2027-11': 'November 2027',
};

describe('TravelDaysCalendar: moving keys', () => {
  it.each([
    ['2026-11-18', 'ArrowLeft', '2026-11-17'],
    ['2026-11-18', 'ArrowRight', '2026-11-19'],
    ['2026-11-18', 'ArrowUp', '2026-11-11'],
    ['2026-11-18', 'ArrowDown', '2026-11-25'],
    ['2026-11-01', 'ArrowLeft', '2026-10-31'],
    ['2026-12-31', 'ArrowRight', '2027-01-01'],
    ['2027-01-03', 'ArrowUp', '2026-12-27'],
    ['2028-02-28', 'ArrowRight', '2028-02-29'],
    ['2028-02-29', 'ArrowRight', '2028-03-01'],
    ['2028-03-07', 'ArrowUp', '2028-02-29'],
    ['2027-03-27', 'ArrowRight', '2027-03-28'],
    ['2027-03-28', 'ArrowRight', '2027-03-29'],
    ['2027-03-21', 'ArrowDown', '2027-03-28'],
    ['2026-10-24', 'ArrowRight', '2026-10-25'],
    ['2026-10-25', 'ArrowRight', '2026-10-26'],
    ['2027-11-01', 'ArrowLeft', '2027-10-31'],
    ['2026-11-18', 'PageUp', '2026-10-18'],
    ['2026-11-18', 'PageDown', '2026-12-18'],
    ['2026-12-31', 'PageDown', '2027-01-31'],
    ['2027-01-31', 'PageUp', '2026-12-31'],
    ['2028-01-31', 'PageDown', '2028-02-29'],
    ['2028-02-29', 'PageUp', '2028-01-29'],
    ['2028-02-29', 'PageDown', '2028-03-29'],
    ['2028-03-31', 'PageUp', '2028-02-29'],
    ['2026-11-18', 'Home', '2026-11-16'],
    ['2026-11-18', 'End', '2026-11-22'],
    ['2026-11-16', 'Home', '2026-11-16'],
    ['2026-11-22', 'End', '2026-11-22'],
    ['2026-11-01', 'Home', '2026-10-26'],
    ['2027-03-28', 'Home', '2027-03-22'],
    ['2026-10-25', 'End', '2026-10-25'],
    ['2026-11-18', 't', '2026-11-02'],
    ['2028-03-31', 'T', '2026-11-02'],
  ])('from %s, %s goes to %s, with and without Shift', (from, key, to) => {
    for (const shiftKey of [false, true]) {
      const { view } = at(from);
      expect(press(key, { shiftKey })).toBe(false);
      expect(cursorIso()).toBe(to);
      expect(monthHeading()).toBe(HEADING[to.slice(0, 7)]);
      view.unmount();
    }
  });

  it('tells the view of the new month only when the cursor leaves the one shown', () => {
    const { spies } = at('2026-11-30');
    press('ArrowLeft');
    expect(spies.onViewMonthChange).not.toHaveBeenCalled();
    press('ArrowRight');
    press('ArrowRight');
    expect(spies.onViewMonthChange.mock.calls).toEqual([[{ year: 2026, month0: 11 }]]);
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'])('leaves every key alone with %s', (modifier) => {
    at('2026-11-18');
    for (const key of ['ArrowRight', 'PageDown', 'Home', 'Enter', 'Escape']) {
      expect(press(key, { [modifier]: true })).toBe(true);
    }
    expect(cursorIso()).toBe('2026-11-18');
  });

  it('leaves Tab, letters and Escape with nothing to drop', () => {
    at('2026-11-18');
    for (const key of ['Tab', 'a', 'Escape']) expect(press(key)).toBe(true);
  });

  it('goes from the default cursor when the month was paged by hand: today, else the 1st', () => {
    at('2026-11-18');
    fireEvent.click(screen.getByTestId('travel-calendar-next'));
    press('ArrowRight');
    expect(cursorIso()).toBe('2026-12-02');
    fireEvent.click(screen.getByTestId('travel-calendar-prev'));
    press('ArrowRight');
    expect(cursorIso()).toBe('2026-11-03');
  });

  it('drops a cursor that is off the month the view moved to, and goes from that month\'s 1st', () => {
    const { rerender, spies } = at('2026-11-18', { draftError: '' });
    expect(cursorIso()).toBe('2026-11-18');
    spies.onViewMonthChange.mockClear();
    act(() => { rerender({ viewMonth: { year: 2027, month0: 0 } }); });
    expect(cursorIso()).toBeNull();
    press('End');
    expect(spies.onViewMonthChange).not.toHaveBeenCalled();
    expect(cursorIso()).toBe('2027-01-03');
  });
});

describe('TravelDaysCalendar: Enter, Space and Escape', () => {
  it.each(['Enter', ' '])('%j drafts a free day, then ends it', (key) => {
    const { spies } = at('2026-11-16');
    expect(press(key)).toBe(false);
    press('ArrowRight');
    press(key);
    expect(spies.onDraftChange.mock.calls).toEqual([
      [{ start: '2026-11-16', end: null }], [{ start: '2026-11-16', end: '2026-11-17' }],
    ]);
  });

  it('opens a trip from Enter, once, and puts the cursor there', () => {
    const { spies } = at('2026-11-05');
    press('Enter');
    expect(spies.onSelectRange.mock.calls).toEqual([[LONDON, '2026-11-05']]);
    expect(spies.onDraftChange).not.toHaveBeenCalled();
  });

  it('acts on the default cursor, and keeps it, when there is none yet', () => {
    const { spies } = mountCalendar();
    press('Enter');
    expect(cursorIso()).toBe('2026-11-02');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-02', end: null }]]);
  });

  it.each([
    ['2026-11-16', 0],
    ['2026-11-05', 1],
  ])('ignores a free day, but still opens a trip, while an add is in flight (%s)', (iso, opened) => {
    const { spies } = at(iso, { draftSaving: true });
    press('Enter');
    expect(spies.onDraftChange).not.toHaveBeenCalled();
    expect(spies.onSelectRange).toHaveBeenCalledTimes(opened);
  });

  it('clears a draft with Escape, once', () => {
    const { spies } = at('2026-11-18', { draft: { start: '2026-11-16', end: '2026-11-17' } });
    expect(press('Escape')).toBe(false);
    expect(press('Escape')).toBe(true);
    expect(spies.onDraftChange.mock.calls).toEqual([[null]]);
  });
});

describe('TravelDaysCalendar: the header and focus', () => {
  it('has no cursor until focused, then today, or the 1st of another month', () => {
    mountCalendar();
    expect(cursorIso()).toBeNull();
    act(() => { grid().focus(); });
    expect(cursorIso()).toBe('2026-11-02');
    fireEvent.click(screen.getByTestId('travel-calendar-next'));
    expect(cursorIso()).toBeNull();
    act(() => { grid().blur(); grid().focus(); });
    expect(cursorIso()).toBe('2026-12-01');
  });

  it('keeps the cursor when focus returns', () => {
    at('2026-11-18');
    act(() => { grid().blur(); grid().focus(); });
    expect(cursorIso()).toBe('2026-11-18');
  });

  it('puts the cursor on today from the Today button', () => {
    at('2027-01-05');
    fireEvent.click(screen.getByTestId('travel-calendar-today'));
    expect(monthHeading()).toBe('November 2026');
    expect(cursorIso()).toBe('2026-11-02');
    expect(screen.getByTestId('travel-calendar-today')).toBeDisabled();
  });

  it('has the requested day in place when focus arrives', () => {
    const calendar = mountCalendar();
    const seen = vi.fn();
    grid().addEventListener('focus', () => seen(grid().getAttribute('aria-activedescendant')));
    requestFocus(calendar.rerender, '2026-11-20', 1);
    expect(seen.mock.calls).toEqual([[cellFor('2026-11-20').id]]);
    expect(grid()).toHaveFocus();
  });

  it('focuses without scrolling, once for each new request object', () => {
    const calendar = mountCalendar();
    const focus = vi.spyOn(grid(), 'focus');
    const request = { iso: '2026-11-20', seq: 1 };
    act(() => { calendar.rerender({ focusRequest: request }); });
    act(() => { calendar.rerender({ focusRequest: request }); });
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    requestFocus(calendar.rerender, '2026-11-24', 2);
    expect(focus).toHaveBeenCalledTimes(2);
    expect(cursorIso()).toBe('2026-11-24');
  });

  it('applies a request once per sequence number', () => {
    const calendar = at('2026-11-20');
    press('ArrowRight');
    requestFocus(calendar.rerender, '2026-11-20', 1);
    expect(cursorIso()).toBe('2026-11-21');
  });

  it('neither focuses nor moves the cursor for a request already held at mount', () => {
    mountCalendar({ focusRequest: { iso: '2026-11-20', seq: 3 } });
    expect(grid()).not.toHaveFocus();
    expect(cursorIso()).toBeNull();
  });

  it('shows no cursor for a request in a month not shown', () => {
    const calendar = mountCalendar();
    requestFocus(calendar.rerender, '2027-03-20', 1);
    expect(cursorIso()).toBeNull();
  });
});
