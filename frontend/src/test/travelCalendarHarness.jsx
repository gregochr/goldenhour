import { useState } from 'react';
import PropTypes from 'prop-types';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { vi } from 'vitest';
import TravelDaysCalendar from '../components/traveldays/TravelDaysCalendar.jsx';
import { draftSpan, monthOf } from '../utils/travelDays.js';

// Shared set-up for the Travel days calendar pins: the calendar with the month and draft held as the view holds them.

/** The real clock the pins run on: Monday 2 Nov 2026. */
export const NOW = new Date('2026-11-02T10:00:00Z');

/** An upcoming three-day trip, and a past one. */
export const LONDON = { id: 1, startDate: '2026-11-04', endDate: '2026-11-06', note: 'London' };
export const LEEDS = { id: 3, startDate: '2026-10-26', endDate: '2026-10-28', note: 'Leeds' };
export const RANGES = [LONDON, LEEDS];

/** The calendar with the view's state around it: the month shown and the draft (ordered, as the view stores it). */
function Host({ spies, start, initialDraft, extra }) {
  const [viewMonth, setViewMonth] = useState(start);
  const [draft, setDraft] = useState(initialDraft);
  return (
    <TravelDaysCalendar
      ranges={RANGES}
      now={NOW}
      viewMonth={viewMonth}
      onViewMonthChange={(month) => { spies.onViewMonthChange(month); setViewMonth(month); }}
      draft={draft}
      onDraftChange={(next) => { spies.onDraftChange(next); setDraft(draftSpan(next)); }}
      addOpen={false}
      onSelectRange={spies.onSelectRange}
      onAddDraft={spies.onAddDraft}
      {...extra}
    />
  );
}

Host.propTypes = {
  spies: PropTypes.object.isRequired,
  start: PropTypes.object.isRequired,
  initialDraft: PropTypes.object,
  extra: PropTypes.object.isRequired,
};

/**
 * Renders the hosted calendar.
 *
 * @param {object} [options] {@code month} an ISO date in the month to show, {@code draft} the starting draft, and any
 *   other calendar prop
 */
export function mountCalendar({ month = '2026-11-02', draft = null, ...extra } = {}) {
  const spies = {
    onViewMonthChange: vi.fn(), onDraftChange: vi.fn(), onSelectRange: vi.fn(), onAddDraft: vi.fn(),
  };
  const props = { spies, start: monthOf(month), initialDraft: draft };
  const view = render(<Host {...props} extra={extra} />);
  const rerender = (next) => view.rerender(<Host {...props} extra={{ ...extra, ...next }} />);
  return { spies, rerender, view };
}

/** A promise the test settles by hand. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A touch tap on a day: down, up, click. */
export const tap = (iso) => {
  down(iso, 'touch');
  up(iso, 'touch');
  click(iso);
};

export const grid = () => screen.getByRole('grid');
export const cellFor = (iso) => screen.getByTestId(`travel-cell-${iso}`);
export const cursorIso = () => {
  const id = grid().getAttribute('aria-activedescendant');
  return id == null ? null : id.slice(-10);
};
export const monthHeading = () => screen.getByTestId('travel-calendar-month').textContent;
export const draftedDays = () => screen.getAllByRole('gridcell')
  .filter((cell) => cell.getAttribute('data-draft') === 'true')
  .map((cell) => cell.getAttribute('data-date'));
export const barText = () => screen.queryByTestId('travel-draft-text')?.textContent ?? null;

export const down = (iso, pointerType = 'mouse', button = 0) => fireEvent.pointerDown(cellFor(iso), { button, pointerType });
export const move = (iso) => fireEvent.pointerMove(cellFor(iso), { pointerType: 'mouse' });
export const up = (iso, pointerType = 'mouse') => fireEvent.pointerUp(cellFor(iso), { button: 0, pointerType });
export const click = (iso) => fireEvent.click(cellFor(iso));
export const press = (key, extra = {}) => fireEvent.keyDown(grid(), { key, ...extra });

/** Puts the cursor on a day the way the view does: a focus request. */
export function requestFocus(rerender, iso, seq) {
  act(() => { rerender({ focusRequest: { iso, seq } }); });
}
