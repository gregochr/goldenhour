import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import {
  LONDON, barText, cellFor, click, cursorIso, down, draftedDays, grid, mountCalendar, move, press, up,
} from './travelCalendarHarness.jsx';

// The calendar's pointer and tap behaviour, pinned before the hooks move out of TravelDaysCalendar.

/** Stubs the browser's hit test: {@code null} means the pointer is off the grid. */
function hitTest() {
  const hit = vi.fn(() => document.body);
  document.elementFromPoint = hit;
  return {
    over: (iso) => hit.mockImplementation(() => cellFor(iso)),
    off: () => hit.mockImplementation(() => document.body),
  };
}

afterEach(() => {
  delete document.elementFromPoint;
});

/** The whole gesture as the browser delivers it: pointer up, the capture is lost, then the click. */
function release(iso) {
  up(iso);
  fireEvent.lostPointerCapture(grid());
  click(iso);
}

describe('TravelDaysCalendar: dragging with a mouse or pen', () => {
  it('drafts forwards as one change, after pointer up, lost capture and the click', () => {
    const { spies } = mountCalendar();
    down('2026-11-16');
    move('2026-11-17');
    expect(draftedDays()).toEqual(['2026-11-16', '2026-11-17']);
    move('2026-11-19');
    expect(spies.onDraftChange).not.toHaveBeenCalled();
    release('2026-11-19');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-16', end: '2026-11-19' }]]);
    expect(barText()).toBe('Mon 16 Nov → Thu 19 Nov · 4 days');
    expect(spies.onSelectRange).not.toHaveBeenCalled();
  });

  it('drafts backwards as an ordered range', () => {
    const { spies } = mountCalendar();
    down('2026-11-19');
    move('2026-11-16');
    expect(draftedDays()).toEqual(['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19']);
    release('2026-11-16');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-16', end: '2026-11-19' }]]);
  });

  it.each([
    ['2026-11-30', '2026-12-02'],
    ['2026-10-30', '2026-11-03'],
  ])('drags over a month end from %s to %s', (from, to) => {
    const { spies } = mountCalendar();
    down(from);
    move(to);
    release(to);
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: from, end: to }]]);
  });

  it('keeps the last day while the pointer is off the grid and follows it back', () => {
    const { spies } = mountCalendar();
    const hit = hitTest();
    hit.over('2026-11-16');
    down('2026-11-16');
    hit.over('2026-11-18');
    fireEvent.pointerMove(grid());
    hit.off();
    fireEvent.pointerMove(grid());
    expect(draftedDays()).toEqual(['2026-11-16', '2026-11-17', '2026-11-18']);
    hit.over('2026-11-20');
    fireEvent.pointerMove(grid());
    expect(draftedDays()).toHaveLength(5);
    hit.off();
    fireEvent.pointerUp(grid(), { button: 0, pointerType: 'mouse' });
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-16', end: '2026-11-20' }]]);
  });

  it('ends on the day under the pointer at release, even with no move onto it', () => {
    const { spies } = mountCalendar();
    down('2026-11-16');
    release('2026-11-18');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-16', end: '2026-11-18' }]]);
  });

  it('makes a plain press one one-day draft', () => {
    const { spies } = mountCalendar();
    down('2026-11-18');
    release('2026-11-18');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-18', end: '2026-11-18' }]]);
  });

  it('captures the pointer and focuses the grid without scrolling', () => {
    mountCalendar();
    const capture = vi.fn();
    grid().setPointerCapture = capture;
    const focus = vi.spyOn(grid(), 'focus');
    fireEvent.pointerDown(cellFor('2026-11-18'), { button: 0, pointerType: 'mouse', pointerId: 7 });
    expect(capture).toHaveBeenCalledWith(7);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('still drags when the capture throws', () => {
    const { spies } = mountCalendar();
    grid().setPointerCapture = () => { throw new Error('no capture'); };
    down('2026-11-16');
    release('2026-11-17');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-16', end: '2026-11-17' }]]);
  });

  it('drags with a pen, and treats a press that names no pointer type as a mouse', () => {
    const { spies } = mountCalendar();
    down('2026-11-16', 'pen');
    move('2026-11-17');
    up('2026-11-17', 'pen');
    fireEvent.pointerDown(cellFor('2026-11-23'), { button: 0 });
    up('2026-11-24');
    expect(spies.onDraftChange.mock.calls).toEqual([
      [{ start: '2026-11-16', end: '2026-11-17' }], [{ start: '2026-11-23', end: '2026-11-24' }],
    ]);
  });

  it.each([['middle', 1], ['right', 2]])('does nothing for the %s button: no focus, no drag', (_name, button) => {
    const { spies } = mountCalendar();
    down('2026-11-18', 'mouse', button);
    up('2026-11-18');
    expect(grid()).not.toHaveFocus();
    expect(spies.onDraftChange).not.toHaveBeenCalled();
  });

  it('starts no drag on a day already in a trip, but focuses the grid; the click then opens the trip', () => {
    const { spies } = mountCalendar();
    down('2026-11-05');
    move('2026-11-09');
    expect(draftedDays()).toEqual([]);
    expect(grid()).toHaveFocus();
    release('2026-11-05');
    expect(spies.onDraftChange).not.toHaveBeenCalled();
    expect(spies.onSelectRange.mock.calls).toEqual([[LONDON, '2026-11-05']]);
    expect(cursorIso()).toBe('2026-11-05');
  });

  it('may drag over a trip and end on one: one change, and the click that follows opens nothing', () => {
    const { spies } = mountCalendar();
    down('2026-11-03');
    move('2026-11-05');
    release('2026-11-05');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-03', end: '2026-11-05' }]]);
    expect(spies.onSelectRange).not.toHaveBeenCalled();
    expect(screen.getByTestId('travel-draft-overlap')).toBeInTheDocument();
  });

  it('swallows only one click, and only one that lands on a day', () => {
    const { spies } = mountCalendar();
    down('2026-11-03');
    move('2026-11-05');
    up('2026-11-05');
    fireEvent.click(grid());
    click('2026-11-05');
    expect(spies.onSelectRange).not.toHaveBeenCalled();
    click('2026-11-05');
    expect(spies.onSelectRange).toHaveBeenCalledTimes(1);
  });

  it('forgets a drag whose click never came, on the next press', () => {
    const { spies } = mountCalendar();
    down('2026-11-16');
    up('2026-11-17');
    down('2026-11-05');
    click('2026-11-05');
    expect(spies.onSelectRange.mock.calls).toEqual([[LONDON, '2026-11-05']]);
  });

  it('drags over past days and today', () => {
    const { spies } = mountCalendar();
    down('2026-10-30');
    move('2026-11-02');
    release('2026-11-02');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-10-30', end: '2026-11-02' }]]);
    expect(cellFor('2026-11-02')).toHaveAttribute('aria-current', 'date');
  });

  it.each([
    ['the browser cancels it', () => fireEvent.pointerCancel(grid())],
    ['the capture is lost', () => fireEvent.lostPointerCapture(grid())],
  ])('drops the drag with no change when %s', (_name, cancel) => {
    const { spies } = mountCalendar();
    down('2026-11-16');
    move('2026-11-18');
    cancel();
    expect(draftedDays()).toEqual([]);
    up('2026-11-18');
    expect(spies.onDraftChange).not.toHaveBeenCalled();
  });

  it('drops a drag on Escape with no change, and the release then does nothing', () => {
    const { spies } = mountCalendar();
    down('2026-11-16');
    move('2026-11-18');
    expect(press('Escape')).toBe(false);
    expect(draftedDays()).toEqual([]);
    up('2026-11-18');
    expect(spies.onDraftChange).not.toHaveBeenCalled();
  });

  it('clears the committed draft once when Escape lands during a second drag', () => {
    const { spies } = mountCalendar({ draft: { start: '2026-11-16', end: '2026-11-17' } });
    down('2026-11-23');
    move('2026-11-24');
    press('Escape');
    up('2026-11-24');
    expect(spies.onDraftChange.mock.calls).toEqual([[null]]);
    expect(barText()).toBeNull();
  });

  it('paints a drag over the committed draft, which comes back when the drag is dropped', () => {
    mountCalendar({ draft: { start: '2026-11-16', end: '2026-11-17' } });
    down('2026-11-23');
    move('2026-11-24');
    expect(draftedDays()).toEqual(['2026-11-23', '2026-11-24']);
    fireEvent.pointerCancel(grid());
    expect(draftedDays()).toEqual(['2026-11-16', '2026-11-17']);
  });

  it('does not start a drag while an add is in flight', () => {
    const { spies } = mountCalendar({ draftSaving: true });
    down('2026-11-16');
    move('2026-11-18');
    release('2026-11-18');
    expect(draftedDays()).toEqual([]);
    expect(spies.onDraftChange).not.toHaveBeenCalled();
  });
});

describe('TravelDaysCalendar: tapping', () => {
  const tap = (iso) => {
    down(iso, 'touch');
    up(iso, 'touch');
    click(iso);
  };

  it('never drags: a touch move paints nothing and the pointer up changes nothing', () => {
    const { spies } = mountCalendar();
    down('2026-11-16', 'touch');
    move('2026-11-18');
    up('2026-11-18', 'touch');
    fireEvent.pointerCancel(grid());
    expect(draftedDays()).toEqual([]);
    expect(spies.onDraftChange).not.toHaveBeenCalled();
    expect(grid()).toHaveFocus();
  });

  it('starts on the first tap and ends on the second, one change each, unordered to the view', () => {
    const { spies } = mountCalendar();
    tap('2026-11-18');
    expect(spies.onDraftChange.mock.calls).toEqual([[{ start: '2026-11-18', end: null }]]);
    expect(cursorIso()).toBe('2026-11-18');
    tap('2026-11-16');
    expect(spies.onDraftChange.mock.calls[1]).toEqual([{ start: '2026-11-18', end: '2026-11-16' }]);
    tap('2026-11-20');
    expect(spies.onDraftChange.mock.calls[2]).toEqual([{ start: '2026-11-20', end: null }]);
  });

  it('opens a trip from a tap and leaves the draft alone', () => {
    const { spies } = mountCalendar();
    tap('2026-10-27');
    expect(spies.onSelectRange).toHaveBeenCalledTimes(1);
    expect(spies.onDraftChange).not.toHaveBeenCalled();
    expect(cursorIso()).toBe('2026-10-27');
  });

  it('ignores a tap on a free day while an add is in flight, but keeps the cursor', () => {
    const { spies } = mountCalendar({ draftSaving: true });
    tap('2026-11-18');
    expect(spies.onDraftChange).not.toHaveBeenCalled();
    expect(cursorIso()).toBe('2026-11-18');
  });

  it('does nothing for a click on a free day that no press began, or after a mouse press on a trip', () => {
    const { spies } = mountCalendar();
    click('2026-11-18');
    down('2026-11-05');
    click('2026-11-18');
    expect(spies.onDraftChange).not.toHaveBeenCalled();
    expect(cursorIso()).not.toBe('2026-11-18');
  });
});

describe('TravelDaysCalendar: the draft bar', () => {
  it('clears from Clear and adds from Add range', () => {
    const { spies } = mountCalendar({ draft: { start: '2026-11-16', end: '2026-11-17' } });
    fireEvent.click(screen.getByTestId('travel-draft-add'));
    expect(spies.onAddDraft).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('travel-draft-clear'));
    expect(spies.onDraftChange.mock.calls).toEqual([[null]]);
  });

  it('shows the bar only when the Add panel is closed, and says "Adding…" while posting', () => {
    const draft = { start: '2026-11-16', end: '2026-11-17' };
    mountCalendar({ draft, draftSaving: true, draftError: 'No.' });
    expect(screen.getByTestId('travel-draft-add')).toHaveTextContent('Adding…');
    expect(screen.getByTestId('travel-draft-add')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('alert')).toBe(screen.getByTestId('travel-draft-error'));
    expect(screen.getByRole('alert')).toHaveTextContent('No.');
  });

  it('draws the draft days but no bar with the Add panel open', () => {
    mountCalendar({ draft: { start: '2026-11-16', end: '2026-11-17' }, addOpen: true });
    expect(barText()).toBeNull();
    expect(draftedDays()).toHaveLength(2);
  });

  it('writes the draft into the live region', () => {
    const { rerender } = mountCalendar({ draft: { start: '2026-11-16', end: null } });
    expect(screen.getByTestId('travel-calendar-live'))
      .toHaveTextContent('November 2026Draft from Mon 16 Nov, pick an end date');
    rerender({ addOpen: true });
    expect(screen.getByTestId('travel-calendar-live').textContent).toBe('November 2026');
  });
});
