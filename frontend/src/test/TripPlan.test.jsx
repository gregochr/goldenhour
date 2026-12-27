import React, { useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';

vi.mock('../api/tripPlanApi.js', () => ({
  fetchTripPlans: vi.fn(), setTripPlanPlace: vi.fn(), fetchTripPlanUpdate: vi.fn(),
}));
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({ useWindowFirstBriefing: vi.fn() }));
vi.mock('../context/WarningsContext.jsx', () => ({ useWarnings: vi.fn(() => ({ warnings: [] })) }));

import { fetchTripPlans, fetchTripPlanUpdate, setTripPlanPlace } from '../api/tripPlanApi.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useWarnings } from '../context/WarningsContext.jsx';
import { TripPlanProvider } from '../context/TripPlanContext.jsx';
import useShellTripPlan from '../hooks/useShellTripPlan.jsx';
import PlanButton, { plannable } from '../components/map/PlanButton.jsx';

const NOW = '2026-05-09T12:00:00Z';
const LOCATIONS = [
  {
    id: 1, name: 'Sample Tor', lat: 1, lon: 2, locationType: ['LANDSCAPE'], enabled: true,
  },
  {
    id: 2, name: 'Invented Pool', lat: 3, lon: 4, locationType: ['LANDSCAPE'], enabled: true,
  },
];
const row = (locationId, targetType = 'SUNRISE', date = '2026-05-10') => ({
  locationId, date, targetType, blueHourEnd: `${date}T04:00:00`, goldenHourEnd: `${date}T19:00:00`,
});
const planOf = (date, type, ...locationIds) => ({
  date, type, locationIds, openedAt: null, outcomeDoneAt: null,
});
const fact = (locationId, name, stars) => ({
  locationId,
  name,
  state: 'RATED',
  stars,
  tooChangeable: false,
  before: { state: 'RATED', stars },
  reason: null,
  latestAt: '2026-05-09T11:00:00Z',
  fresh: true,
  history: { points: [] },
});
const UPDATE = {
  date: '2026-05-10',
  type: 'SUNRISE',
  baselineAt: '2026-05-08T20:00:00Z',
  baselinePassed: false,
  latestForecastAt: '2026-05-09T11:00:00Z',
  places: [fact(1, 'Sample Tor', 4), fact(2, 'Invented Pool', 3)],
  best: [1],
  bestBefore: [1],
};

let openMap;

/** The shell as far as a plan needs it: the two strips and the page. */
function Shell({ map = true }) {
  const [planPage, setPlanPage] = useState(null);
  const plan = useShellTripPlan({
    locations: LOCATIONS, planPage, setPlanPage, openMap, onOpenMapTab: map ? () => {} : null, mapPane: map ? <div /> : null,
  });
  return (
    <>
      <div data-testid="week">{plan.strip}</div>
      <div data-testid="map">{plan.mapStrip}</div>
      {plan.page}
    </>
  );
}

const mount = (props) => render(<TripPlanProvider on><Shell {...props} /></TripPlanProvider>);
const strip = () => screen.getByTestId('trip-plan-strip');
const openPage = async () => {
  await screen.findByTestId('trip-plan-strip');
  await act(async () => { fireEvent.click(strip()); });
  return screen.getByTestId('trip-plan-page');
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  vi.clearAllMocks();
  openMap = vi.fn();
  useWarnings.mockReturnValue({ warnings: [] });
  useWindowFirstBriefing.mockReturnValue({
    scoreRows: [row(1), row(2), row(1, 'SUNSET', '2026-05-09')],
    briefing: { days: [] },
    effectiveReachById: new Map([[1, { driveMinutes: 30, driveTo: null, distanceMiles: 9 }]]),
    origin: null,
  });
  fetchTripPlans.mockResolvedValue({ plans: [planOf('2026-05-10', 'SUNRISE', 1, 2)] });
  fetchTripPlanUpdate.mockResolvedValue(UPDATE);
});

afterEach(() => vi.useRealTimers());

describe('the strip', () => {
  it('draws nothing for a reader with no plan', async () => {
    fetchTripPlans.mockResolvedValue({ plans: [] });
    mount();
    await act(async () => {});
    expect(screen.queryByTestId('trip-plan-strip')).not.toBeInTheDocument();
    expect(screen.queryByTestId('map-trip-plan-strip')).not.toBeInTheDocument();
  });

  it('names the plan and when the update is from before it opens, reading no update', async () => {
    mount();
    const button = await screen.findByTestId('trip-plan-strip');
    expect(button).toHaveTextContent("Tomorrow's sunrise plan · 2 places");
    expect(button).toHaveTextContent(/Update from about \d\d:\d\d/);
    expect(screen.getByTestId('map-trip-plan-strip')).toHaveTextContent("Tomorrow's sunrise plan");
    expect(fetchTripPlanUpdate).not.toHaveBeenCalled();
  });

  it('leads with the headline once the opening time has passed', async () => {
    vi.setSystemTime(new Date('2026-05-10T03:00:00Z'));
    mount();
    expect(await screen.findAllByText('No change in ratings overnight.')).toHaveLength(2);
  });

  it('goes once the event has passed', async () => {
    vi.setSystemTime(new Date('2026-05-10T05:00:00Z'));
    mount();
    await act(async () => {});
    expect(screen.queryByTestId('trip-plan-strip')).not.toBeInTheDocument();
  });

  it('keeps a plan whose event time is unknown until its day is over', async () => {
    useWindowFirstBriefing.mockReturnValue({
      scoreRows: [], briefing: { days: [] }, effectiveReachById: new Map(), origin: null,
    });
    mount();
    expect(await screen.findByTestId('trip-plan-strip')).toHaveTextContent('Your plan');
  });
});

describe('the page', () => {
  it('shows the served answer, a card per place and one amber button for the best', async () => {
    mount();
    const page = await openPage();
    expect(within(page).getByTestId('trip-plan-headline')).toHaveTextContent('Sample Tor looks best so far, 4★.');
    expect(within(page).getByTestId('trip-plan-latest')).toHaveTextContent('Latest forecast 12:00');
    const cards = within(page).getAllByTestId('trip-plan-card');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('Sample Tor4★');
    expect(within(page).getByTestId('trip-plan-go')).toHaveTextContent(/Leave by/);
    expect(within(page).getByRole('link', { name: 'Directions to Invented Pool. Opens maps in a new tab.' }))
      .toHaveAttribute('target', '_blank');
  });

  it('closes by its ✕ and shows the places on the map', async () => {
    mount();
    let page = await openPage();
    await act(async () => { fireEvent.click(within(page).getByRole('button', { name: 'Close the plan' })); });
    expect(screen.queryByTestId('trip-plan-page')).not.toBeInTheDocument();
    page = await openPage();
    fireEvent.click(within(page).getByRole('button', { name: 'See on the map' }));
    expect(openMap).toHaveBeenCalledWith({ window: { date: '2026-05-10', eventType: 'SUNRISE' }, from: expect.any(Function) });
    expect(openMap.mock.calls[0][0].from()).toBe(screen.getByTestId('map-trip-plan-strip'));
  });

  it('offers no map with none', async () => {
    mount({ map: false });
    const page = await openPage();
    expect(within(page).queryByRole('button', { name: 'See on the map' })).not.toBeInTheDocument();
  });

  it('removes a place, and closes when the last one goes', async () => {
    fetchTripPlans.mockResolvedValue({ plans: [planOf('2026-05-10', 'SUNRISE', 1)] });
    fetchTripPlanUpdate.mockResolvedValue({ ...UPDATE, places: [fact(1, 'Sample Tor', 4)] });
    setTripPlanPlace.mockResolvedValue({ plans: [] });
    mount();
    const page = await openPage();
    await act(async () => { fireEvent.click(within(page).getByRole('button', { name: 'Remove Sample Tor' })); });
    expect(setTripPlanPlace).toHaveBeenCalledWith('2026-05-10', 'SUNRISE', 1, false);
    expect(screen.queryByTestId('trip-plan-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trip-plan-strip')).not.toBeInTheDocument();
  });

  it('says it is loading, and does not headline an answer about other places', async () => {
    fetchTripPlanUpdate.mockResolvedValue({ ...UPDATE, places: [fact(1, 'Sample Tor', 4)] });
    mount();
    const page = await openPage();
    expect(within(page).getByRole('status')).toHaveTextContent('Loading your plan');
    expect(within(page).queryByTestId('trip-plan-headline')).not.toBeInTheDocument();
  });

  it('offers Try again on a failure, with directions still working', async () => {
    fetchTripPlanUpdate.mockRejectedValueOnce(new Error('down'));
    mount();
    const page = await openPage();
    expect(within(page).getByRole('alert')).toHaveTextContent("Couldn't load your plan");
    expect(within(page).getByRole('link', { name: 'Directions to Sample Tor. Opens maps in a new tab.' })).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(page).getByRole('button', { name: 'Try again' })); });
    expect(within(page).getByTestId('trip-plan-headline')).toHaveTextContent('Sample Tor');
  });

  it('keeps focus in the page through a removal and its Undo target', async () => {
    setTripPlanPlace.mockResolvedValue({ plans: [planOf('2026-05-10', 'SUNRISE', 2)] });
    mount();
    const page = await openPage();
    await act(async () => { fireEvent.click(within(page).getByRole('button', { name: 'Remove Sample Tor' })); });
    expect(within(page).getByRole('button', { name: 'Close the plan' })).toHaveFocus();
  });

  it('reads the update again only once the change has been saved', async () => {
    let saved;
    setTripPlanPlace.mockReturnValue(new Promise((resolve) => { saved = resolve; }));
    mount();
    const page = await openPage();
    await act(async () => { fireEvent.click(within(page).getByRole('button', { name: 'Remove Sample Tor' })); });
    expect(fetchTripPlanUpdate).toHaveBeenCalledTimes(1);
    fetchTripPlanUpdate.mockResolvedValue({ ...UPDATE, places: [fact(2, 'Invented Pool', 3)], best: [2], bestBefore: [2] });
    await act(async () => { saved({ plans: [planOf('2026-05-10', 'SUNRISE', 2)] }); });
    expect(fetchTripPlanUpdate).toHaveBeenCalledTimes(2);
    expect(within(page).getByTestId('trip-plan-headline')).toHaveTextContent('Invented Pool');
  });

  it('does not open over another dialog', async () => {
    mount();
    await screen.findByTestId('trip-plan-strip');
    const other = document.body.appendChild(document.createElement('div'));
    other.setAttribute('aria-modal', 'true');
    await act(async () => { fireEvent.click(strip()); });
    expect(screen.queryByTestId('trip-plan-page')).not.toBeInTheDocument();
    other.remove();
  });

  it('names the places under one warning, once', async () => {
    useWarnings.mockReturnValue({
      enabled: true,
      stale: false,
      lastCheckedAt: NOW,
      attribution: 'Met Office',
      metOfficeUrl: 'https://example.test/warnings',
      warnings: [{
        warningId: 'W1',
        level: 'AMBER',
        weatherTypes: ['SNOW'],
        validFrom: '2026-05-10T00:00:00Z',
        validTo: '2026-05-10T12:00:00Z',
        locationIds: [1, 2],
        headline: 'Snow',
        updated: false,
      }],
    });
    mount();
    const page = await openPage();
    expect(within(page).getByTestId('trip-plan-warnings')).toHaveTextContent('At Sample Tor, Invented Pool:');
  });

  it('draws the moves and the words for a place with no star', async () => {
    const history = {
      points: [
        { at: '2026-05-09T02:00:00Z', state: 'RATED', stars: 3, tooChangeable: false },
        { at: '2026-05-09T11:00:00Z', state: 'RATED', stars: 4, tooChangeable: false },
      ],
      move: { from: 3, to: 4, at: '2026-05-09T11:00:00Z', acrossGap: false },
      reason: null,
    };
    fetchTripPlans.mockResolvedValue({ plans: [planOf('2026-05-10', 'SUNRISE', 1, 2, 7)] });
    fetchTripPlanUpdate.mockResolvedValue({
      ...UPDATE,
      places: [
        { ...fact(1, 'Sample Tor', 4), history },
        { ...fact(2, 'Invented Pool', null), state: 'STOOD_DOWN' },
        { ...fact(7, null, null), state: 'UNAVAILABLE', history: null },
      ],
    });
    mount();
    const page = await openPage();
    const cards = within(page).getAllByTestId('trip-plan-card');
    expect(within(cards[0]).getByRole('img', { name: /Rating at each forecast/ })).toBeInTheDocument();
    expect(cards[1]).toHaveTextContent('Stood down');
    expect(cards[2]).toHaveTextContent('A placeNo longer available');
  });

  it('names the other plan on the strip and switches to it on the page', async () => {
    fetchTripPlans.mockResolvedValue({
      plans: [planOf('2026-05-10', 'SUNRISE', 1, 2), planOf('2026-05-09', 'SUNSET', 1)],
    });
    mount();
    expect(await screen.findByTestId('trip-plan-strip')).toHaveTextContent("· and tomorrow's sunrise");
    const page = await openPage();
    const which = within(page).getByRole('group', { name: 'Which plan' });
    expect(within(which).getByRole('button', { name: 'Today sunset' })).toHaveAttribute('aria-pressed', 'true');
    await act(async () => { fireEvent.click(within(which).getByRole('button', { name: 'Tomorrow sunrise' })); });
    expect(within(screen.getByTestId('trip-plan-page')).getAllByTestId('trip-plan-card')).toHaveLength(2);
  });
});

describe('the card button', () => {
  const event = {
    kind: 'solar', date: '2026-05-10', eventType: 'SUNRISE', past: false,
  };
  const button = (over = {}) => render(
    <TripPlanProvider on={over.on ?? true}>
      <PlanButton location={over.location ?? LOCATIONS[1]} event={over.event ?? event}>
        <a href="https://example.test/">go</a>
      </PlanButton>
    </TripPlanProvider>,
  );

  it('plans and unplans, naming the place and event', async () => {
    fetchTripPlans.mockResolvedValue({ plans: [] });
    setTripPlanPlace.mockResolvedValue({ plans: [planOf('2026-05-10', 'SUNRISE', 2)] });
    button();
    const add = await screen.findByRole('button', { name: 'Plan Invented Pool for Tomorrow sunrise' });
    await act(async () => { fireEvent.click(add); });
    expect(setTripPlanPlace).toHaveBeenCalledWith('2026-05-10', 'SUNRISE', 2, true);
    expect(screen.getByRole('button', { name: 'Planned: Invented Pool for Tomorrow sunrise. Remove from the plan.' }))
      .toHaveTextContent('Planned');
  });

  it('is only the directions link when the reader has no plans to hold', async () => {
    button({ on: false });
    await act(async () => {});
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'go' })).toBeInTheDocument();
  });

  it('refuses a past, night, travel-day, disabled, wildlife or woodland case', () => {
    const at = LOCATIONS[0];
    expect(plannable(at, event, false)).toBe(true);
    expect(plannable(at, { ...event, past: true }, false)).toBe(false);
    expect(plannable(at, { ...event, kind: 'night' }, false)).toBe(false);
    expect(plannable(at, event, true)).toBe(false);
    expect(plannable(at, null, false)).toBe(false);
    expect(plannable({ ...at, id: null }, event, false)).toBe(false);
    expect(plannable({ ...at, enabled: false }, event, false)).toBe(false);
    expect(plannable({ ...at, locationType: ['WILDLIFE'] }, event, false)).toBe(false);
    expect(plannable({ ...at, locationType: ['WOODLAND'] }, event, false)).toBe(false);
    expect(plannable({ ...at, locationType: 'BLUEBELL' }, event, false)).toBe(false);
    expect(plannable({ ...at, locationType: undefined }, event, false)).toBe(true);
  });
});
