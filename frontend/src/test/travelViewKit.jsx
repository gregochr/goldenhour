import { StrictMode } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { vi, beforeEach, afterEach } from 'vitest';
import TravelDaysView from '../components/TravelDaysView.jsx';
import {
  fetchTravelDays, addTravelDay, updateTravelDay, deleteTravelDay,
} from '../api/travelDayApi';
import {
  LONDON, NOW, deferred, tap,
} from './travelCalendarHarness.jsx';

export {
  LONDON, fetchTravelDays, addTravelDay, updateTravelDay, deleteTravelDay,
};

// The whole Travel days view, for the tests about answers that arrive late. The test file mocks the API.

export const SINGLE = { id: 2, startDate: '2026-11-10', endDate: '2026-11-10', note: null };
export const MADE = { id: 10, startDate: '2026-11-18', endDate: '2026-11-19', note: null };
export const LONDON_REFUSED = 'Failed to remove travel range: Wed 4 Nov → Fri 6 Nov';
export const TAKEN = { response: { status: 400, data: { error: 'Those days are taken.' } } };

/** Mounts the view in StrictMode, as the app does, and waits for the list. */
export async function mount(ranges = [LONDON, SINGLE]) {
  fetchTravelDays.mockResolvedValue(ranges);
  const view = render(<StrictMode><TravelDaysView /></StrictMode>);
  await screen.findByTestId(`travel-days-row-${ranges[0].id}`);
  return view;
}

export const byId = (id) => screen.getByTestId(id);
export const allById = (id) => screen.queryAllByTestId(id).map((node) => node.textContent);
export const pressId = (id) => fireEvent.click(byId(id));
export const openRow = (id) => pressId(`travel-days-row-${id}`);
export const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' });
export const settle = (answer) => act(async () => { answer?.(); });

/** A request held open: the mock returns it, the test settles it. */
export function held(mock) {
  const request = deferred();
  mock.mockReturnValueOnce(request.promise);
  return request;
}

export function fillAdd(range = MADE) {
  fireEvent.change(byId('travel-day-start'), { target: { value: range.startDate } });
  fireEvent.change(byId('travel-day-end'), { target: { value: range.endDate } });
}

export function draftDays() {
  tap(MADE.startDate);
  tap(MADE.endDate);
}

/** Leaves for another Operations tab, as ManageView does: the address changes and the view goes. */
export function leave(view) {
  window.location.hash = '#manage/models';
  view.unmount();
}

/** Comes back to the tab, reading {@code ranges}. */
export async function comeBack(ranges) {
  window.location.hash = '#manage/traveldays';
  return mount(ranges);
}

/** Fresh spies, the pinned clock and the tab's own address for each test in the calling suite. */
export function pinViewWorld() {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    window.location.hash = '#manage/traveldays';
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

/** Removes both ranges; the reads after each are left for the test to answer. */
export async function removeBothWithHeldReads() {
  await mount();
  deleteTravelDay.mockResolvedValue();
  const older = held(fetchTravelDays);
  const newer = held(fetchTravelDays);
  for (const id of [1, 2]) {
    openRow(id);
    await settle(() => pressId(`travel-day-delete-${id}`));
  }
  return { older, newer };
}
