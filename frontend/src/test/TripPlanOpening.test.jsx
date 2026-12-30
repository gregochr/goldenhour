/**
 * Opening by itself and "How was it?" (plan-a-shoot-plan.md §4), over the real provider and hooks: the page opens once,
 * only when nothing else has the screen, and after the event the strip asks without naming a place.
 */
import React, { useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, renderHook, screen, within,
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
vi.mock('../context/WarningsContext.jsx', () => ({ useWarnings: vi.fn(() => ({ warnings: [] })) }));
// The page is lazy in the app (TripPlanLazy.test.jsx tests that); here it is there at once.
vi.mock('../components/shell/shellChunks.js', async (original) => ({
  ...await original(),
  TripPlanPage: (await import('../components/plan/TripPlanPage.jsx')).default,
  warmTripPlanPage: () => {},
}));

import {
  fetchTripPlans, fetchTripPlanUpdate, postTripPlanOpened, postTripPlanOutcomeDone, setTripPlanPlace,
} from '../api/tripPlanApi.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { LIST_RETRY_MS, TripPlanProvider, useTripPlans } from '../context/TripPlanContext.jsx';
import useShellTripPlan from '../hooks/useShellTripPlan.jsx';
import { usePostcodePrompt } from '../hooks/usePostcodePrompt.js';

const LOCATIONS = [
  { id: 1, name: 'Sample Tor', lat: 1, lon: 2, locationType: ['LANDSCAPE'], enabled: true },
  { id: 2, name: 'Invented Pool', lat: 3, lon: 4, locationType: ['LANDSCAPE'], enabled: true },
];
/** The sunrise at 05:00 on the 10th (UK 06:00, BST); with no drive times it opens two hours before. */
const EVENT = '2026-05-10T05:00:00';
const row = (locationId) => ({
  locationId, date: '2026-05-10', targetType: 'SUNRISE', blueHourEnd: EVENT,
});
const planOf = (ids, over = {}) => ({
  date: '2026-05-10', type: 'SUNRISE', locationIds: ids, openedAt: null, outcomeDoneAt: null, ...over,
});
const fact = (locationId, name, fresh) => ({
  locationId,
  name,
  state: 'RATED',
  stars: 5 - locationId,
  tooChangeable: false,
  before: { state: 'RATED', stars: 5 - locationId },
  reason: null,
  latestAt: '2026-05-10T02:00:00Z',
  fresh,
  history: { points: [] },
});
const updateOf = (ids, fresh = true) => ({
  date: '2026-05-10',
  type: 'SUNRISE',
  baselineAt: '2026-05-09T21:00:00Z',
  baselinePassed: true,
  latestForecastAt: '2026-05-10T02:00:00Z',
  places: ids.map((id) => fact(id, LOCATIONS[id - 1].name, fresh)),
  best: [ids[0]],
  bestBefore: [ids[0]],
});

const BEFORE = '2026-05-10T02:00:00Z';
const OPEN = '2026-05-10T03:30:00Z';

let openMap;
let api;

/** The reader's plans as the shell draws them, plus a field to type in. */
function Shell({ operationsShown = false, onApi, locations = LOCATIONS }) {
  const [planPage, setPlanPage] = useState(null);
  const trips = useTripPlans();
  onApi?.(trips);
  const plan = useShellTripPlan({
    locations, planPage, setPlanPage, openMap, onOpenMapTab: () => {}, mapPane: <div />, operationsShown,
  });
  return (
    <>
      <input aria-label="Search" />
      <input type="checkbox" aria-label="Tick" />
      <div>{plan.strip}</div>
      {plan.page}
    </>
  );
}

const flush = () => act(async () => {});
const mount = async (props = {}) => {
  const view = render(<TripPlanProvider on><Shell onApi={(value) => { api = value; }} {...props} /></TripPlanProvider>);
  await flush();
  await flush();
  return view;
};
const page = () => screen.queryByTestId('trip-plan-page');
const strip = () => screen.queryByTestId('trip-plan-strip');

let visibility = 'visible';
const comeBack = async (at) => {
  if (at) vi.setSystemTime(new Date(at));
  visibility = 'hidden';
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  visibility = 'visible';
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await flush();
};
const closePage = () => act(async () => { fireEvent.click(screen.getByTestId('trip-plan-close')); });

function briefing(over = {}) {
  useWindowFirstBriefing.mockReturnValue({
    scoreRows: [row(1), row(2)],
    briefing: { days: [] },
    effectiveReachById: new Map(),
    reachSettled: true,
    scoresLoaded: true,
    scoresSettled: true,
    origin: null,
    ...over,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(OPEN));
  vi.clearAllMocks();
  openMap = vi.fn();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  briefing();
  fetchTripPlans.mockResolvedValue({ plans: [planOf([1, 2])] });
  fetchTripPlanUpdate.mockResolvedValue(updateOf([1, 2]));
  postTripPlanOpened.mockResolvedValue();
  postTripPlanOutcomeDone.mockResolvedValue();
});

afterEach(() => {
  delete document.visibilityState;
  vi.useRealTimers();
});

describe('opening by itself', () => {
  it('opens on the first load after the opening time, and says so to the server once', async () => {
    await mount();
    expect(page()).toBeInTheDocument();
    expect(postTripPlanOpened).toHaveBeenCalledTimes(1);
    expect(postTripPlanOpened).toHaveBeenCalledWith('2026-05-10', 'SUNRISE');
    await closePage();
    await comeBack();
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).toHaveBeenCalledTimes(1);
  });

  it('keeps the postcode prompt waiting while it is up, so the two never stack', async () => {
    await mount();
    expect(page()).toBeInTheDocument();
    const prompt = renderHook(() => usePostcodePrompt({
      postcodePromptDue: true, postcodePromptSuppressed: false,
    }));
    expect(prompt.result.current.showPostcodePrompt).toBe(false);
    await closePage();
    await flush();
    expect(prompt.result.current.showPostcodePrompt).toBe(true);
  });

  it('waits for the reader to come back once the time has passed', async () => {
    vi.setSystemTime(new Date(BEFORE));
    await mount();
    expect(page()).not.toBeInTheDocument();
    // The clock passing the time with the app in front opens nothing.
    vi.setSystemTime(new Date(OPEN));
    await flush();
    expect(page()).not.toBeInTheDocument();
    await comeBack(OPEN);
    expect(page()).toBeInTheDocument();
  });

  it('holds off while a place has no new forecast, and opens at the fallback without it', async () => {
    vi.setSystemTime(new Date('2026-05-10T03:10:00Z'));
    fetchTripPlanUpdate.mockResolvedValue(updateOf([1, 2], false));
    await mount();
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
    await comeBack('2026-05-10T04:00:00Z');
    expect(page()).toBeInTheDocument();
  });

  it('judges nothing until the drive times have arrived', async () => {
    briefing({ reachSettled: false });
    const view = await mount();
    expect(page()).not.toBeInTheDocument();
    briefing();
    view.rerender(<TripPlanProvider on><Shell /></TripPlanProvider>);
    await flush();
    expect(page()).toBeInTheDocument();
  });

  it('does not open a plan the server says has opened', async () => {
    fetchTripPlans.mockResolvedValue({ plans: [planOf([1, 2], { openedAt: '2026-05-10T03:00:00Z' })] });
    await mount();
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
  });

  it('does not open after the event', async () => {
    vi.setSystemTime(new Date('2026-05-10T05:10:00Z'));
    await mount();
    expect(page()).not.toBeInTheDocument();
  });

  it('does not spend the opening on a page hidden behind another dialog', async () => {
    const other = document.body.appendChild(document.createElement('div'));
    other.setAttribute('role', 'dialog');
    await mount();
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
    other.remove();
    await comeBack();
    expect(page()).toBeInTheDocument();
  });

  it('does not open while the reader is typing, but does with a tick box in focus', async () => {
    vi.setSystemTime(new Date(BEFORE));
    await mount();
    screen.getByRole('textbox', { name: 'Search' }).focus();
    await comeBack(OPEN);
    expect(page()).not.toBeInTheDocument();
    screen.getByRole('checkbox', { name: 'Tick' }).focus();
    await comeBack();
    expect(page()).toBeInTheDocument();
  });

  it('does not open over Operations', async () => {
    await mount({ operationsShown: true });
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
  });

  it('makes no request, and opens nothing, with plans off (Lite, or under a Rewind)', async () => {
    render(<TripPlanProvider on={false}><Shell /></TripPlanProvider>);
    await flush();
    expect(page()).not.toBeInTheDocument();
    expect(fetchTripPlans).not.toHaveBeenCalled();
    expect(fetchTripPlanUpdate).not.toHaveBeenCalled();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
  });

  it('does not reopen in the same session when the server never heard it open', async () => {
    postTripPlanOpened.mockRejectedValue(new Error('offline'));
    await mount();
    await closePage();
    await comeBack();
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).toHaveBeenCalledTimes(1);
  });

  it('counts opening it from the strip after the time, and not before', async () => {
    vi.setSystemTime(new Date(BEFORE));
    await mount();
    await act(async () => { fireEvent.click(strip()); });
    await flush();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
    await closePage();
    vi.setSystemTime(new Date(OPEN));
    await act(async () => { fireEvent.click(strip()); });
    await flush();
    expect(postTripPlanOpened).toHaveBeenCalledTimes(1);
  });

  it('says it again when an Undo brings back a plan whose page had opened', async () => {
    fetchTripPlans.mockResolvedValue({ plans: [planOf([1])] });
    fetchTripPlanUpdate.mockResolvedValue(updateOf([1]));
    await mount();
    expect(postTripPlanOpened).toHaveBeenCalledTimes(1);
    await closePage();
    setTripPlanPlace.mockResolvedValue({ plans: [] });
    await act(async () => { await api.setPlanned('2026-05-10', 'SUNRISE', 1, false); });
    setTripPlanPlace.mockResolvedValue({ plans: [planOf([1])] });
    await act(async () => { await api.setPlanned('2026-05-10', 'SUNRISE', 1, true, { undo: true, reopen: true }); });
    expect(postTripPlanOpened).toHaveBeenCalledTimes(2);
    await comeBack();
    expect(page()).not.toBeInTheDocument();
  });
});

describe('what the opening waits for', () => {
  const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  };
  const rerender = async (view) => {
    view.rerender(<TripPlanProvider on><Shell onApi={(value) => { api = value; }} /></TripPlanProvider>);
    await flush();
    await flush();
  };

  it('waits for the scores, so a long drive is not judged on the two-hour fallback', async () => {
    // 150 minutes away: it opens at 02:30, long before two hours ahead of the event.
    vi.setSystemTime(new Date('2026-05-10T01:30:00Z'));
    const reach = new Map([[1, { driveMinutes: 150, driveTo: null }], [2, { driveMinutes: 150, driveTo: null }]]);
    briefing({ scoreRows: [], scoresSettled: false, scoresLoaded: false, loading: false, effectiveReachById: reach });
    const view = await mount();
    expect(page()).not.toBeInTheDocument();
    briefing({ effectiveReachById: reach });
    await rerender(view);
    expect(page()).toBeInTheDocument();
  });

  it('waits for the roster, which is an empty list until it arrives, with the scores after it', async () => {
    vi.setSystemTime(new Date('2026-05-10T01:30:00Z'));
    const reach = new Map([[1, { driveMinutes: 150, driveTo: null }], [2, { driveMinutes: 150, driveTo: null }]]);
    briefing({ scoreRows: [], effectiveReachById: reach });
    const view = await mount({ locations: [] });
    expect(page()).not.toBeInTheDocument();
    briefing({ scoreRows: [], scoresSettled: false, scoresLoaded: false, effectiveReachById: reach });
    view.rerender(<TripPlanProvider on><Shell /></TripPlanProvider>);
    await flush();
    expect(page()).not.toBeInTheDocument();
    briefing({ effectiveReachById: reach });
    view.rerender(<TripPlanProvider on><Shell /></TripPlanProvider>);
    await flush();
    await flush();
    expect(page()).toBeInTheDocument();
  });

  it('judges with no leave-by once the scores have failed', async () => {
    briefing({ scoreRows: [], scoresSettled: true, scoresLoaded: false });
    fetchTripPlanUpdate.mockResolvedValue(updateOf([1, 2]));
    await mount();
    expect(strip()).toBeInTheDocument();
  });

  it('does not spend the opening on a hidden tab, and opens on the return', async () => {
    visibility = 'hidden';
    await mount();
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
    await comeBack();
    expect(page()).toBeInTheDocument();
    expect(postTripPlanOpened).toHaveBeenCalledTimes(1);
  });

  it('does not say a page was opened while the tab showing it is hidden, and says it on the return', async () => {
    vi.setSystemTime(new Date(BEFORE));
    await mount();
    await act(async () => { fireEvent.click(strip()); });
    await flush();
    visibility = 'hidden';
    vi.setSystemTime(new Date(OPEN));
    // The clock ticks on in a hidden tab: a render past the opening time.
    await act(async () => { api.markOpened('2030-01-01', 'SUNRISE'); });
    expect(postTripPlanOpened).not.toHaveBeenCalledWith('2026-05-10', 'SUNRISE');
    await comeBack();
    expect(postTripPlanOpened).toHaveBeenCalledWith('2026-05-10', 'SUNRISE');
  });

  it('opens nothing on an update whose re-read failed', async () => {
    // Past the nominal time with nothing new yet: an answer is read and held, and nothing opens.
    vi.setSystemTime(new Date('2026-05-10T03:10:00Z'));
    fetchTripPlanUpdate.mockResolvedValue(updateOf([1, 2], false));
    await mount();
    expect(page()).not.toBeInTheDocument();
    // Past the fallback the old answer would do, but this return's re-read failed.
    fetchTripPlanUpdate.mockRejectedValue(new Error('offline'));
    await comeBack('2026-05-10T04:00:00Z');
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
  });

  it('judges only on a list read since the return', async () => {
    vi.setSystemTime(new Date(BEFORE));
    await mount();
    const list = deferred();
    fetchTripPlans.mockReturnValue(list.promise);
    await comeBack(OPEN);
    // Another device may have opened it: the old list cannot say.
    expect(page()).not.toBeInTheDocument();
    await act(async () => { list.resolve({ plans: [planOf([1, 2], { openedAt: '2026-05-10T03:20:00Z' })] }); });
    await flush();
    expect(page()).not.toBeInTheDocument();
  });

  it('asks for the list once more when a waking phone fails the first read', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(BEFORE));
    await mount();
    fetchTripPlans.mockRejectedValueOnce(new Error('no network yet'));
    await comeBack(OPEN);
    expect(page()).not.toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(LIST_RETRY_MS); });
    await flush();
    await flush();
    expect(page()).toBeInTheDocument();
  });

  it('takes a write\'s answer as this visit\'s list', async () => {
    vi.setSystemTime(new Date(BEFORE));
    await mount();
    fetchTripPlans.mockRejectedValue(new Error('offline'));
    await comeBack(OPEN);
    expect(api.listVisit).not.toBe(api.visit);
    setTripPlanPlace.mockResolvedValue({ plans: [planOf([1, 2])] });
    await act(async () => { await api.setPlanned('2026-05-10', 'SUNRISE', 2, true); });
    expect(api.listVisit).toBe(api.visit);
  });

  it('does not open while a change is on its way', async () => {
    briefing({ reachSettled: false });
    const view = await mount();
    setTripPlanPlace.mockReturnValue(new Promise(() => {}));
    // A place for another window: the nearest plan's answer still fits.
    await act(async () => { void api.setPlanned('2026-05-10', 'SUNSET', 2, true); });
    briefing();
    await rerender(view);
    expect(page()).not.toBeInTheDocument();
    expect(postTripPlanOpened).not.toHaveBeenCalled();
  });
});

describe('Undo of a removal', () => {
  const removeAll = async () => {
    fetchTripPlans.mockResolvedValue({ plans: [planOf([1], { openedAt: '2026-05-10T03:00:00Z' })] });
    fetchTripPlanUpdate.mockResolvedValue(updateOf([1]));
    await mount();
    setTripPlanPlace.mockResolvedValue({ plans: [] });
    await act(async () => { await api.setPlanned('2026-05-10', 'SUNRISE', 1, false); });
  };
  const pressUndo = () => act(async () => { notify.mock.calls.at(-1)[0].onUndo(); });

  it('says again that it had opened, from the toast', async () => {
    await removeAll();
    setTripPlanPlace.mockResolvedValue({ plans: [planOf([1])] });
    await pressUndo();
    await flush();
    expect(postTripPlanOpened).toHaveBeenCalledWith('2026-05-10', 'SUNRISE');
    await comeBack();
    expect(page()).not.toBeInTheDocument();
  });

  it('keeps it opened while another change is still on its way, and when saying so fails', async () => {
    await removeAll();
    postTripPlanOpened.mockRejectedValue(new Error('offline'));
    setTripPlanPlace.mockResolvedValueOnce({ plans: [planOf([1])] }).mockReturnValue(new Promise(() => {}));
    await act(async () => {
      notify.mock.calls.at(-1)[0].onUndo();
      void api.setPlanned('2026-05-10', 'SUNRISE', 2, true);
    });
    await flush();
    expect(postTripPlanOpened).toHaveBeenCalledWith('2026-05-10', 'SUNRISE');
    expect(api.hasOpened('2026-05-10', 'SUNRISE')).toBe(true);
  });
});

describe('when the strip and page say it opens by itself', () => {
  it('gives the time on the strip and under the headline', async () => {
    vi.setSystemTime(new Date(BEFORE));
    await mount();
    expect(strip()).toHaveTextContent('Opens by itself from about 04:00');
    await act(async () => { fireEvent.click(strip()); });
    await flush();
    expect(screen.getByTestId('trip-plan-opens')).toHaveTextContent(
      'Check back from about 04:00 today for the latest forecast before you set off.',
    );
  });

  it('names the day of a time the evening before', async () => {
    vi.setSystemTime(new Date('2026-05-09T12:00:00Z'));
    briefing({ effectiveReachById: new Map([[1, { driveMinutes: 400, driveTo: null }]]) });
    await mount();
    expect(strip()).toHaveTextContent(/Opens by itself from about \d\d:\d\d \(Sat\)/);
  });

  it('offers neither once it has opened', async () => {
    await mount();
    expect(screen.queryByTestId('trip-plan-opens')).not.toBeInTheDocument();
    expect(strip()).not.toHaveTextContent('from about');
  });
});

describe('How was it?', () => {
  const AFTER = '2026-05-10T05:31:00Z';
  const ask = () => mount().then(() => screen.queryByTestId('trip-plan-strip'));

  it('asks from half an hour after the event, naming no place', async () => {
    vi.setSystemTime(new Date('2026-05-10T05:29:00Z'));
    await mount();
    expect(strip()).not.toBeInTheDocument();
    await comeBack(AFTER);
    expect(strip()).toHaveTextContent("How was this morning's sunrise?");
    expect(strip()).toHaveTextContent('If you went, rate the place you chose');
    expect(strip().textContent).not.toMatch(/Sample Tor|Invented Pool/);
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });

  it('asks about the sunset in the evening, until 22:00', async () => {
    vi.setSystemTime(new Date('2026-05-10T20:00:00Z'));
    fetchTripPlans.mockResolvedValue({ plans: [planOf([1], { type: 'SUNSET' })] });
    briefing({ scoreRows: [{ ...row(1), targetType: 'SUNSET', goldenHourEnd: '2026-05-10T19:00:00' }] });
    await ask();
    expect(strip()).toHaveTextContent("How was this evening's sunset?");
    await comeBack('2026-05-10T21:00:00Z');
    expect(strip()).not.toBeInTheDocument();
  });

  it('stops asking at noon after a sunrise', async () => {
    vi.setSystemTime(new Date('2026-05-10T10:59:00Z'));
    await mount();
    expect(strip()).toBeInTheDocument();
    await comeBack('2026-05-10T11:00:00Z');
    expect(strip()).not.toBeInTheDocument();
  });

  it('does not ask about a plan already answered', async () => {
    vi.setSystemTime(new Date(AFTER));
    fetchTripPlans.mockResolvedValue({ plans: [planOf([1], { outcomeDoneAt: AFTER })] });
    await mount();
    expect(strip()).not.toBeInTheDocument();
  });

  it('goes for good on Not now, even if the server never heard it', async () => {
    vi.setSystemTime(new Date(AFTER));
    postTripPlanOutcomeDone.mockRejectedValue(new Error('offline'));
    await mount();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Not now' })); });
    expect(postTripPlanOutcomeDone).toHaveBeenCalledWith('2026-05-10', 'SUNRISE');
    expect(strip()).not.toBeInTheDocument();
    await comeBack();
    expect(strip()).not.toBeInTheDocument();
  });

  it('goes for good when a planned place is rated, and stays for another place', async () => {
    vi.setSystemTime(new Date(AFTER));
    fetchTripPlans.mockResolvedValue({ plans: [planOf([1])] });
    await mount();
    await act(async () => { api.noteRated(2, '2026-05-10', 'SUNRISE'); });
    expect(postTripPlanOutcomeDone).not.toHaveBeenCalled();
    await act(async () => { api.noteRated(1, '2026-05-10', 'SUNRISE'); });
    await act(async () => { api.noteRated(1, '2026-05-10', 'SUNRISE'); });
    expect(postTripPlanOutcomeDone).toHaveBeenCalledTimes(1);
    expect(strip()).not.toBeInTheDocument();
  });

  it('opens the map at that window for the only place, with no page', async () => {
    vi.setSystemTime(new Date(AFTER));
    fetchTripPlans.mockResolvedValue({ plans: [planOf([1])] });
    await mount();
    await act(async () => { fireEvent.click(strip()); });
    expect(page()).not.toBeInTheDocument();
    expect(openMap).toHaveBeenCalledWith({
      window: { date: '2026-05-10', eventType: 'SUNRISE' },
      focus: { kind: 'location', id: 1, name: 'Sample Tor' },
      from: expect.any(Function),
    });
  });

  it('asks which of several, with a button each and nothing ranked', async () => {
    vi.setSystemTime(new Date(AFTER));
    await mount();
    await act(async () => { fireEvent.click(strip()); });
    await flush();
    const opened = page();
    expect(within(opened).getByTestId('trip-plan-which')).toHaveTextContent('Which one did you go to?');
    expect(within(opened).getAllByTestId('trip-plan-went').map((b) => b.textContent))
      .toEqual(['Sample Tor', 'Invented Pool']);
    expect(opened.textContent).not.toMatch(/★|best|Directions/);
    await act(async () => { fireEvent.click(within(opened).getByRole('button', { name: 'Invented Pool' })); });
    expect(openMap).toHaveBeenCalledWith(expect.objectContaining({
      focus: { kind: 'location', id: 2, name: 'Invented Pool' },
    }));
  });

  const sunsetRow = { ...row(1), targetType: 'SUNSET', goldenHourEnd: '2026-05-10T19:00:00' };
  const twoPlans = () => {
    fetchTripPlans.mockResolvedValue({
      plans: [planOf([1]), planOf([1], { type: 'SUNSET', openedAt: '2026-05-10T09:00:00Z' })],
    });
    fetchTripPlanUpdate.mockResolvedValue({ ...updateOf([1]), type: 'SUNSET' });
    // Nine hours away: tonight's plan opens in the morning, while this morning is still being asked about.
    briefing({
      scoreRows: [row(1), sunsetRow], effectiveReachById: new Map([[1, { driveMinutes: 540, driveTo: null }]]),
    });
  };

  it('mentions the plan ahead, and gives way to it once that one has reached its opening time', async () => {
    vi.setSystemTime(new Date('2026-05-10T07:00:00Z'));
    twoPlans();
    await mount();
    expect(strip()).toHaveTextContent("How was this morning's sunrise?");
    expect(strip()).toHaveTextContent("If you went, rate the place you chose · and today's sunset");
    await comeBack('2026-05-10T10:30:00Z');
    expect(strip()).not.toHaveTextContent('How was');
    expect(strip()).toHaveTextContent(/sunset plan|Sample Tor/);
  });

  it('opens the page for one asked place while a plan is ahead, so that plan can still be reached', async () => {
    vi.setSystemTime(new Date('2026-05-10T07:00:00Z'));
    twoPlans();
    await mount();
    await act(async () => { fireEvent.click(strip()); });
    await flush();
    expect(openMap).not.toHaveBeenCalled();
    expect(within(page()).getByTestId('trip-plan-which')).toHaveTextContent("How was this morning's sunrise?");
    const choices = within(within(page()).getByTestId('trip-plan-switch')).getAllByRole('button');
    expect(choices.map((b) => b.textContent)).toEqual(['Today sunrise', 'Today sunset']);
    await act(async () => { fireEvent.click(choices[1]); });
    await flush();
    expect(within(page()).queryByTestId('trip-plan-which')).not.toBeInTheDocument();
    expect(within(page()).getByTestId('trip-plan-headline')).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(page()).getByRole('button', { name: 'Today sunrise' })); });
    expect(within(page()).getByTestId('trip-plan-which')).toBeInTheDocument();
  });
});
