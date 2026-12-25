import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import TravelDaysView from '../components/TravelDaysView.jsx';
import {
  LONDON, NOW, deferred, tap,
} from './travelCalendarHarness.jsx';

vi.mock('../api/travelDayApi', () => ({
  fetchTravelDays: vi.fn(),
  addTravelDay: vi.fn(),
  updateTravelDay: vi.fn(),
  deleteTravelDay: vi.fn(),
}));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: () => true }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

import {
  fetchTravelDays, addTravelDay, updateTravelDay, deleteTravelDay,
} from '../api/travelDayApi';

// Answers that arrive after the reader has moved on, and what the screen does while one is out.

const SINGLE = { id: 2, startDate: '2026-11-10', endDate: '2026-11-10', note: null };
const MADE = { id: 10, startDate: '2026-11-18', endDate: '2026-11-19', note: null };
const LONDON_REFUSED = 'Failed to remove travel range: Wed 4 Nov → Fri 6 Nov';

/** Mounts the view in StrictMode, as the app does, and waits for the list. */
async function mount() {
  fetchTravelDays.mockResolvedValue([LONDON, SINGLE]);
  const view = render(<StrictMode><TravelDaysView /></StrictMode>);
  await screen.findByTestId('travel-days-row-1');
  return view;
}

const byId = (id) => screen.getByTestId(id);
const pressId = (id) => fireEvent.click(byId(id));
const openRow = (id) => pressId(`travel-days-row-${id}`);
const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' });
const settle = (answer) => act(async () => { answer(); });

/** A request held open: the mock returns it, the test settles it. */
function held(mock) {
  const request = deferred();
  mock.mockReturnValueOnce(request.promise);
  return request;
}

function fillAdd() {
  fireEvent.change(byId('travel-day-start'), { target: { value: MADE.startDate } });
  fireEvent.change(byId('travel-day-end'), { target: { value: MADE.endDate } });
}

function draftDays() {
  tap(MADE.startDate);
  tap(MADE.endDate);
}

/** Presses Remove on London and moves to the single day before the answer. */
async function removeLondonThenOpenSingle() {
  await mount();
  const request = held(deleteTravelDay);
  openRow(1);
  pressId('travel-day-delete-1');
  openRow(2);
  return request;
}

/** Leaves for another Operations tab, as ManageView does: the address changes and the view goes. */
function leave(view) {
  window.location.hash = '#manage/models';
  view.unmount();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  window.location.hash = '#manage/traveldays';
});

afterEach(() => {
  vi.useRealTimers();
});

describe('an answer after the reader has left', () => {
  it.each([
    ['the Add panel', () => { pressId('travel-day-add-open'); fillAdd(); pressId('travel-day-add'); }],
    ['the draft bar', () => { draftDays(); pressId('travel-draft-add'); }],
  ])('does not pull them back when %s added a range', async (_, add) => {
    const view = await mount();
    const request = held(addTravelDay);
    add();
    leave(view);
    await settle(() => request.resolve(MADE));
    expect(window.location.hash).toBe('#manage/models');
  });

  it('does not rewrite their address when a range was removed', async () => {
    const view = await mount();
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    leave(view);
    await settle(() => request.resolve());
    expect(window.location.hash).toBe('#manage/models');
  });

  it('still opens the new range for a reader who stayed, under StrictMode', async () => {
    await mount();
    addTravelDay.mockResolvedValue(MADE);
    pressId('travel-day-add-open');
    fillAdd();
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => pressId('travel-day-add'));
    expect(window.location.hash).toBe('#manage/traveldays/10');
  });
});

describe('a removal still out when another range is opened', () => {
  it('says which range was refused, even once it is open again, and drops that on the next try', async () => {
    const request = await removeLondonThenOpenSingle();
    openRow(1);
    await settle(() => request.reject(new Error('down')));
    expect(byId('travel-notice')).toHaveTextContent(LONDON_REFUSED);
    expect(byId('travel-day-delete-1')).not.toHaveAttribute('aria-disabled');
    held(deleteTravelDay);
    pressId('travel-day-delete-1');
    expect(screen.queryByTestId('travel-notice')).not.toBeInTheDocument();
  });

  it('lets the other range be closed at once', async () => {
    await removeLondonThenOpenSingle();
    escape();
    expect(screen.queryByTestId('travel-panel')).not.toBeInTheDocument();
  });

  it('shows Remove as busy on going back, and sends nothing more', async () => {
    await removeLondonThenOpenSingle();
    openRow(1);
    const button = byId('travel-day-delete-1');
    expect(button).toHaveTextContent('Removing…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(deleteTravelDay).toHaveBeenCalledTimes(1);
  });

  it('leaves the other range\'s own save guarded when it answers', async () => {
    const request = await removeLondonThenOpenSingle();
    held(updateTravelDay);
    pressId('travel-panel-edit');
    pressId('travel-edit-save');
    await settle(() => request.resolve());
    escape();
    expect(byId('travel-edit-form')).toBeInTheDocument();
  });
});

describe('the draft bar refused after the Add panel was opened', () => {
  it('says why, and keeps the dates when the panel is closed', async () => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    pressId('travel-day-add-open');
    await settle(() => request.reject({ response: { status: 400, data: { error: 'Those days are taken.' } } }));
    expect(byId('travel-notice')).toHaveTextContent('Those days are taken.');
    pressId('travel-add-cancel');
    expect(byId('travel-draft-text')).toHaveTextContent('Wed 18 Nov → Thu 19 Nov · 2 days');
  });

  it('still says why under the bar when the panel\'s own add succeeded first', async () => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    pressId('travel-day-add-open');
    const other = { id: 11, startDate: '2026-11-24', endDate: '2026-11-25', note: null };
    fireEvent.change(byId('travel-day-start'), { target: { value: other.startDate } });
    fireEvent.change(byId('travel-day-end'), { target: { value: other.endDate } });
    addTravelDay.mockResolvedValue(other);
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, other]);
    await settle(() => pressId('travel-day-add'));
    await settle(() => request.reject({ response: { status: 400, data: { error: 'Those days are taken.' } } }));
    expect(byId('travel-draft-error')).toHaveTextContent('Those days are taken.');
    expect(byId('travel-draft-text')).toHaveTextContent('Wed 18 Nov → Thu 19 Nov · 2 days');
  });
});

describe('focus and size while busy', () => {
  it('keeps Remove one width as its words change', async () => {
    await mount();
    openRow(1);
    expect(byId('travel-day-delete-1')).toHaveClass('min-w-[6.5rem]');
  });

  it('keeps the draft bar\'s Add range focusable while it is out, sending once, and after a refusal', async () => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    const button = byId('travel-draft-add');
    button.focus();
    fireEvent.click(button);
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(addTravelDay).toHaveBeenCalledTimes(1);
    await settle(() => request.reject(new Error('down')));
    expect(button).toHaveFocus();
    expect(button).not.toHaveAttribute('aria-disabled');
  });

  it('moves focus to the list heading once the removed range has left the list', async () => {
    await mount();
    deleteTravelDay.mockResolvedValue();
    openRow(1);
    byId('travel-day-delete-1').focus();
    const reload = held(fetchTravelDays);
    await settle(() => pressId('travel-day-delete-1'));
    await settle(() => reload.resolve([SINGLE]));
    expect(screen.queryByTestId('travel-days-row-1')).not.toBeInTheDocument();
    expect(byId('travel-heading')).toHaveFocus();
  });
});
