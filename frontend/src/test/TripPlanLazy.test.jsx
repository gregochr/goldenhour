/**
 * The plan page is a lazy chunk (plan-a-shoot-plan.md §4): asked for only once there is a plan, and until it is on screen
 * nothing is said to have opened, while Escape, Back and focus behave as they do with the page up. The chunk here is a
 * real `lazy()` over a module the test holds back or fails.
 */
import React, { useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';

vi.mock('../api/tripPlanApi.js', () => ({
  fetchTripPlans: vi.fn(),
  setTripPlanPlace: vi.fn(),
  fetchTripPlanUpdate: vi.fn(),
  postTripPlanOpened: vi.fn(),
  postTripPlanOutcomeDone: vi.fn(),
}));
const notify = vi.fn();
vi.mock('../context/FavouritesContext.jsx', () => ({ useFavourites: () => ({ notify }) }));
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({ useWindowFirstBriefing: vi.fn() }));
vi.mock('../context/WarningsContext.jsx', () => ({ useWarnings: () => ({ warnings: [] }) }));
vi.mock('../hooks/useBackLayer.js', () => ({ default: vi.fn() }));

const LOCATIONS = [{
  id: 1, name: 'Example Castle', lat: 1, lon: 2, locationType: ['LANDSCAPE'], enabled: true,
}];
const EVENT = '2026-05-10T05:00:00';
const OPEN = '2026-05-10T03:30:00Z';
const PLAN = {
  date: '2026-05-10', type: 'SUNRISE', locationIds: [1], openedAt: null, outcomeDoneAt: null,
};
const UPDATE = {
  date: '2026-05-10',
  type: 'SUNRISE',
  baselineAt: '2026-05-09T21:00:00Z',
  baselinePassed: true,
  latestForecastAt: '2026-05-10T02:00:00Z',
  places: [{
    locationId: 1, name: 'Example Castle', state: 'RATED', stars: 4, tooChangeable: false,
    before: { state: 'RATED', stars: 4 }, reason: null, latestAt: '2026-05-10T02:00:00Z', fresh: true,
    history: { points: [] },
  }],
  best: [1],
  bestBefore: [1],
};

let chunk;
let requested;

/** A fresh module registry each time, so each test's chunk is its own `lazy()`. */
async function load() {
  vi.resetModules();
  requested = vi.fn();
  let settle;
  chunk = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  chunk.catch(() => {});
  vi.doMock('../components/plan/TripPlanPage.jsx', async () => {
    requested();
    await chunk;
    return { default: ({ onClose }) => <div data-testid="arrived"><button type="button" onClick={onClose}>x</button></div> };
  });
  const api = await import('../api/tripPlanApi.js');
  const briefing = await import('../context/WindowFirstBriefingContext.jsx');
  const { TripPlanProvider } = await import('../context/TripPlanContext.jsx');
  const { default: useShellTripPlan } = await import('../hooks/useShellTripPlan.jsx');
  const { default: useBackLayer } = await import('../hooks/useBackLayer.js');
  briefing.useWindowFirstBriefing.mockReturnValue({
    scoreRows: [{ locationId: 1, date: '2026-05-10', targetType: 'SUNRISE', blueHourEnd: EVENT }],
    briefing: { days: [] },
    effectiveReachById: new Map(),
    reachSettled: true,
    scoresLoaded: true,
    scoresSettled: true,
    origin: null,
  });
  api.fetchTripPlanUpdate.mockResolvedValue(UPDATE);
  api.postTripPlanOpened.mockResolvedValue();

  function Shell() {
    const [planPage, setPlanPage] = useState(null);
    const plan = useShellTripPlan({
      locations: LOCATIONS, planPage, setPlanPage, openMap: () => {}, onOpenMapTab: () => {}, mapPane: <div />,
    });
    return (
      <>
        <div>{plan.strip}</div>
        {plan.page}
      </>
    );
  }
  return {
    api, settle, useBackLayer, mount: () => render(<TripPlanProvider on><Shell /></TripPlanProvider>),
  };
}

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
};
const standIn = () => screen.queryByTestId('trip-plan-page-fallback');
const arrived = () => screen.queryByTestId('arrived');
const strip = () => screen.getByTestId('trip-plan-strip');
const backOpen = (useBackLayer) => useBackLayer.mock.calls.at(-1)[0].open;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(OPEN));
  vi.clearAllMocks();
});

afterEach(() => {
  vi.doUnmock('../components/plan/TripPlanPage.jsx');
  vi.useRealTimers();
});

describe('the lazy plan page', () => {
  it('is not asked for while there is no plan', async () => {
    const t = await load();
    t.api.fetchTripPlans.mockResolvedValue({ plans: [] });
    t.mount();
    await flush();
    expect(requested).not.toHaveBeenCalled();
  });

  it('is asked for as soon as there is a plan, before anything is pressed', async () => {
    const t = await load();
    t.api.fetchTripPlans.mockResolvedValue({ plans: [{ ...PLAN, openedAt: OPEN }] });
    t.mount();
    await flush();
    expect(requested).toHaveBeenCalledTimes(1);
    expect(standIn()).not.toBeInTheDocument();
    expect(arrived()).not.toBeInTheDocument();
  });

  it('opens by itself on a first load, and says so only once it is on screen', async () => {
    const t = await load();
    t.api.fetchTripPlans.mockResolvedValue({ plans: [PLAN] });
    t.mount();
    await flush();
    expect(standIn()).toBeInTheDocument();
    expect(backOpen(t.useBackLayer)).toBe(true);
    expect(t.api.postTripPlanOpened).not.toHaveBeenCalled();
    await act(async () => { t.settle.resolve(); });
    await flush();
    expect(arrived()).toBeInTheDocument();
    expect(standIn()).not.toBeInTheDocument();
  });

  it('closes on Escape while it is on its way, leaving focus on the strip and nothing said', async () => {
    const t = await load();
    t.api.fetchTripPlans.mockResolvedValue({ plans: [{ ...PLAN, openedAt: OPEN }] });
    t.mount();
    await flush();
    strip().focus();
    await act(async () => { fireEvent.click(strip()); });
    expect(standIn()).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(standIn()).not.toBeInTheDocument();
    expect(backOpen(t.useBackLayer)).toBe(false);
    expect(strip()).toHaveFocus();
    await act(async () => { t.settle.resolve(); });
    await flush();
    expect(arrived()).not.toBeInTheDocument();
    expect(t.api.postTripPlanOpened).not.toHaveBeenCalled();
  });

  it('goes when the event passes before it arrives', async () => {
    const t = await load();
    t.api.fetchTripPlans.mockResolvedValue({ plans: [PLAN] });
    t.mount();
    await flush();
    expect(standIn()).toBeInTheDocument();
    vi.setSystemTime(new Date('2026-05-10T07:00:00Z'));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await flush();
    expect(standIn()).not.toBeInTheDocument();
    expect(t.api.postTripPlanOpened).not.toHaveBeenCalled();
  });

  it('says nothing was opened when it fails to load, and the strip still works', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = await load();
    t.api.fetchTripPlans.mockResolvedValue({ plans: [PLAN] });
    t.mount();
    await flush();
    await act(async () => { t.settle.reject(new Error('Failed to fetch dynamically imported module')); });
    await flush();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(backOpen(t.useBackLayer)).toBe(true);
    expect(t.api.postTripPlanOpened).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /close/i })); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(strip()); });
    await flush();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    console.error.mockRestore();
  });
});
