import React, { useLayoutEffect } from 'react';
import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';

vi.mock('../api/tripPlanApi.js', () => ({
  fetchTripPlans: vi.fn(), setTripPlanPlace: vi.fn(), fetchTripPlanUpdate: vi.fn(),
}));
vi.mock('../api/favouritesApi.js', () => ({ fetchFavourites: vi.fn(), setFavourite: vi.fn() }));
vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));

import { fetchTripPlans, fetchTripPlanUpdate, setTripPlanPlace } from '../api/tripPlanApi.js';
import { fetchFavourites } from '../api/favouritesApi.js';
import { fetchAreaDirectory } from '../api/areasApi.js';
import { FavouritesProvider } from '../context/FavouritesContext.jsx';
import { PLAN_SAVE_FAILED, TripPlanProvider, useTripPlans } from '../context/TripPlanContext.jsx';

const DATE = '2026-05-10';
const plan = (...locationIds) => ({
  date: DATE, type: 'SUNRISE', locationIds, openedAt: null, outcomeDoneAt: null,
});

const spy = { current: null };
function Spy() {
  const plans = useTripPlans();
  useLayoutEffect(() => { spy.current = plans; });
  return (
    <div>
      <span data-testid="status">{plans.status}</span>
      <span data-testid="ids">{plans.plans.map((p) => p.locationIds.join(',')).join(';')}</span>
      <span data-testid="update">{plans.updateFor(DATE, 'SUNRISE')?.data?.type ?? ''}</span>
      <span data-testid="failed">{String(Boolean(plans.updateFor(DATE, 'SUNRISE')?.failed))}</span>
    </div>
  );
}

const mount = (on = true) => render(
  <FavouritesProvider pro={on}>
    <TripPlanProvider on={on}><Spy /></TripPlanProvider>
  </FavouritesProvider>,
);
const ids = () => screen.getByTestId('ids');

describe('TripPlanProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    spy.current = null;
    fetchFavourites.mockResolvedValue({ places: [], areas: [], locationIds: [] });
    fetchAreaDirectory.mockResolvedValue([]);
    fetchTripPlans.mockResolvedValue({ plans: [plan(1)] });
  });

  it('⚠️ makes no request at all when off', async () => {
    mount(false);
    expect(screen.getByTestId('status')).toHaveTextContent('off');
    expect(spy.current.isPlanned(DATE, 'SUNRISE', 1)).toBe(false);
    await act(async () => { await spy.current.setPlanned(DATE, 'SUNRISE', 1, true); });
    spy.current.readUpdate(DATE, 'SUNRISE', 'x');
    expect(fetchTripPlans).not.toHaveBeenCalled();
    expect(setTripPlanPlace).not.toHaveBeenCalled();
    expect(fetchTripPlanUpdate).not.toHaveBeenCalled();
  });

  it('is an error when the list cannot be read', async () => {
    fetchTripPlans.mockRejectedValue(new Error('down'));
    mount();
    expect(await screen.findByText('error')).toBeInTheDocument();
  });

  it('adds at once, then says so with Undo', async () => {
    setTripPlanPlace.mockResolvedValueOnce({ plans: [plan(1, 2)] }).mockResolvedValueOnce({ plans: [plan(1)] });
    mount();
    await screen.findByText('ready');
    await act(async () => { await spy.current.setPlanned(DATE, 'SUNRISE', 2, true); });
    expect(ids()).toHaveTextContent('1,2');
    expect(spy.current.isPlanned(DATE, 'SUNRISE', 2)).toBe(true);
    expect(screen.getByText(/^Added to your plan for .*sunrise\.$/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })); });
    expect(await screen.findByText('Undone.')).toBeInTheDocument();
    expect(setTripPlanPlace).toHaveBeenLastCalledWith(DATE, 'SUNRISE', 2, false);
    expect(ids()).toHaveTextContent(/^1$/);
  });

  it('puts a failed change back and says why, showing the server sentence for a refused one', async () => {
    setTripPlanPlace.mockRejectedValue(new Error('down'));
    mount();
    await screen.findByText('ready');
    await act(async () => { await spy.current.setPlanned(DATE, 'SUNRISE', 2, true); });
    expect(ids()).toHaveTextContent(/^1$/);
    expect(screen.getByText(PLAN_SAVE_FAILED)).toBeInTheDocument();
    setTripPlanPlace.mockRejectedValue({ response: { status: 409, data: { error: 'A plan holds four places.' } } });
    await act(async () => { await spy.current.setPlanned(DATE, 'SUNRISE', 3, true); });
    expect(screen.getByText('A plan holds four places.')).toBeInTheDocument();
    expect(fetchTripPlans).toHaveBeenCalledTimes(3);
  });

  it('reads the list again when the app returns to the front', async () => {
    mount();
    await screen.findByText('ready');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetchTripPlans).toHaveBeenCalledTimes(2);
  });

  it('reads an update once per signature, keeps it through a failed re-read and rejects a body with no places', async () => {
    fetchTripPlanUpdate.mockResolvedValue({ type: 'SUNRISE', places: [] });
    mount();
    await screen.findByText('ready');
    await act(async () => {
      spy.current.readUpdate(DATE, 'SUNRISE', 'a');
      spy.current.readUpdate(DATE, 'SUNRISE', 'a');
    });
    expect(fetchTripPlanUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('update')).toHaveTextContent('SUNRISE');
    fetchTripPlanUpdate.mockRejectedValue(new Error('down'));
    await act(async () => { spy.current.readUpdate(DATE, 'SUNRISE', 'b'); });
    expect(screen.getByTestId('update')).toHaveTextContent('SUNRISE');
    expect(screen.getByTestId('failed')).toHaveTextContent('true');
    fetchTripPlanUpdate.mockResolvedValue({});
    await act(async () => { spy.current.readUpdate(DATE, 'SUNRISE', 'c'); });
    expect(screen.getByTestId('update')).toHaveTextContent(/^$/);
  });

  it('keeps quiet when hidden, and drops an answer to a read that a change or a newer read overtook', async () => {
    let listed;
    let first;
    let saved;
    mount();
    await screen.findByText('ready');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetchTripPlans).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();

    fetchTripPlans.mockReturnValue(new Promise((resolve) => { listed = resolve; }));
    setTripPlanPlace.mockReturnValue(new Promise((resolve) => { saved = resolve; }));
    let run;
    await act(async () => { run = spy.current.setPlanned(DATE, 'SUNRISE', 2, true); });
    expect(spy.current.saving).toBe(true);
    // A re-read sent while the change is on its way does not know of it, however late it answers.
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => { saved({ plans: [plan(1, 2)] }); await run; });
    await act(async () => { listed({ plans: [plan(1)] }); });
    expect(ids()).toHaveTextContent('1,2');
    expect(spy.current.saving).toBe(false);

    fetchTripPlanUpdate.mockReturnValueOnce(new Promise((resolve) => { first = resolve; }))
      .mockResolvedValue({ type: 'SUNRISE', places: [] });
    await act(async () => {
      spy.current.readUpdate(DATE, 'SUNRISE', 'old');
      spy.current.readUpdate(DATE, 'SUNRISE', 'new');
    });
    await act(async () => { first({ type: 'OLD', places: [] }); });
    expect(screen.getByTestId('update')).toHaveTextContent('SUNRISE');
  });

  it('confirms only the last of two quick changes, and re-reads once after they fail', async () => {
    const answers = [];
    setTripPlanPlace.mockImplementation(() => new Promise((resolve, reject) => { answers.push({ resolve, reject }); }));
    mount();
    await screen.findByText('ready');
    let both;
    await act(async () => {
      both = Promise.all([
        spy.current.setPlanned(DATE, 'SUNRISE', 2, true), spy.current.setPlanned(DATE, 'SUNRISE', 3, true),
      ]);
    });
    await act(async () => { answers[0].reject(new Error('down')); });
    expect(spy.current.saving).toBe(true);
    fetchTripPlans.mockRejectedValue(new Error('down'));
    await act(async () => { answers[1].reject(new Error('down')); await both; });
    expect(ids()).toHaveTextContent(/^1$/);
    expect(fetchTripPlans).toHaveBeenCalledTimes(2);
  });

  it('⚠️ sends nothing queued, confirms nothing and re-reads nothing once the reader has signed out', async () => {
    let first;
    setTripPlanPlace.mockReturnValueOnce(new Promise((resolve, reject) => { first = reject; }));
    const view = mount();
    await screen.findByText('ready');
    let both;
    await act(async () => {
      both = Promise.all([
        spy.current.setPlanned(DATE, 'SUNRISE', 2, true), spy.current.setPlanned(DATE, 'SUNRISE', 3, true),
      ]);
    });
    view.unmount();
    await act(async () => { first(new Error('401')); await both; });
    expect(setTripPlanPlace).toHaveBeenCalledTimes(1);
    expect(fetchTripPlans).toHaveBeenCalledTimes(1);
  });

  it('sends a queued change for no one once the role no longer has plans', async () => {
    let first;
    setTripPlanPlace.mockReturnValueOnce(new Promise((resolve) => { first = resolve; }));
    const tree = (on) => (
      <FavouritesProvider pro={on}>
        <TripPlanProvider on={on}><Spy /></TripPlanProvider>
      </FavouritesProvider>
    );
    const view = render(tree(true));
    await screen.findByText('ready');
    let both;
    await act(async () => {
      both = Promise.all([
        spy.current.setPlanned(DATE, 'SUNRISE', 2, true), spy.current.setPlanned(DATE, 'SUNRISE', 3, true),
      ]);
    });
    view.rerender(tree(false));
    await act(async () => { first({ plans: [plan(1, 2)] }); await both; });
    expect(setTripPlanPlace).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Added to your plan/)).not.toBeInTheDocument();
  });

  it.each([
    ['with the write on the wire', 1],
    ['with another queued behind it', 2],
  ])('is not left saving when the role flips under it %s', async (_name, count) => {
    let first;
    setTripPlanPlace.mockReturnValueOnce(new Promise((resolve) => { first = resolve; }));
    const tree = (on) => (
      <FavouritesProvider pro={on}>
        <TripPlanProvider on={on}><Spy /></TripPlanProvider>
      </FavouritesProvider>
    );
    const view = render(tree(true));
    await screen.findByText('ready');
    let all;
    await act(async () => {
      all = Promise.all([2, 3].slice(0, count).map((id) => spy.current.setPlanned(DATE, 'SUNRISE', id, true)));
    });
    expect(spy.current.saving).toBe(true);
    view.rerender(tree(false));
    view.rerender(tree(true));
    await act(async () => { first({ plans: [plan(1, 2)] }); await all; });
    expect(spy.current.saving).toBe(false);
  });

  it('stays saving for the new session\'s write while an ended session\'s lands', async () => {
    let old;
    let fresh;
    setTripPlanPlace
      .mockReturnValueOnce(new Promise((resolve) => { old = resolve; }))
      .mockReturnValueOnce(new Promise((resolve) => { fresh = resolve; }));
    const tree = (on) => (
      <FavouritesProvider pro={on}>
        <TripPlanProvider on={on}><Spy /></TripPlanProvider>
      </FavouritesProvider>
    );
    const view = render(tree(true));
    await screen.findByText('ready');
    let before;
    await act(async () => { before = spy.current.setPlanned(DATE, 'SUNRISE', 2, true); });
    view.rerender(tree(false));
    view.rerender(tree(true));
    await screen.findByText('ready');
    let after;
    await act(async () => { after = spy.current.setPlanned(DATE, 'SUNRISE', 3, true); });
    await act(async () => { old({ plans: [plan(1, 2)] }); await before; });
    expect(spy.current.saving).toBe(true);
    await act(async () => { fresh({ plans: [plan(1, 3)] }); await after; });
    expect(spy.current.saving).toBe(false);
  });
});
