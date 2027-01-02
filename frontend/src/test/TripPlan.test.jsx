import React, { useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';

vi.mock('../api/tripPlanApi.js', () => ({
  fetchTripPlans: vi.fn(),
  setTripPlanPlace: vi.fn(),
  fetchTripPlanUpdate: vi.fn(),
  postTripPlanOpened: vi.fn(() => Promise.resolve()),
  postTripPlanOutcomeDone: vi.fn(() => Promise.resolve()),
}));
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({ useWindowFirstBriefing: vi.fn() }));
vi.mock('../context/WarningsContext.jsx', () => ({ useWarnings: vi.fn(() => ({ warnings: [] })) }));
// The page is lazy in the app (TripPlanLazy.test.jsx tests that); here it is there at once.
vi.mock('../components/shell/shellChunks.js', async (original) => ({
  ...await original(),
  TripPlanPage: (await import('../components/plan/TripPlanPage.jsx')).default,
  warmTripPlanPage: () => {},
}));

import { fetchTripPlans, fetchTripPlanUpdate, setTripPlanPlace } from '../api/tripPlanApi.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useWarnings } from '../context/WarningsContext.jsx';
import { TripPlanProvider } from '../context/TripPlanContext.jsx';
import useShellTripPlan from '../hooks/useShellTripPlan.jsx';
import { MAPS_APP_KEY, setMapsApp } from '../utils/mapsApp.js';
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
  before: null,
  reason: null,
  latestAt: '2026-05-09T11:00:00Z',
  fresh: false,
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
  bestBefore: [],
};
/** The morning's answer: the baseline has passed and every place has a newer forecast. */
const OPENED = {
  ...UPDATE,
  baselinePassed: true,
  latestForecastAt: '2026-05-10T02:00:00Z',
  places: UPDATE.places.map((p) => ({
    ...p, before: { state: 'RATED', stars: p.stars }, fresh: true, latestAt: '2026-05-10T02:00:00Z',
  })),
  bestBefore: [1],
};

let openMap;

/** The shell as far as a plan needs it: the two strips and the page. */
function Shell({ map = true, mapOpen = false, guideModal = false }) {
  const [planPage, setPlanPage] = useState(null);
  const plan = useShellTripPlan({
    locations: LOCATIONS, planPage, setPlanPage, openMap, onOpenMapTab: map ? () => {} : null, mapPane: map ? <div /> : null,
    guideModal,
  });
  return (
    <>
      {/* As the app has them: This week inert under the open map, the map view hidden while shut. */}
      <div data-testid="week" inert={mapOpen}>{plan.strip}</div>
      <div data-testid="map" hidden={!mapOpen}>{plan.mapStrip}</div>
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
    expect(button).toHaveTextContent(/Opens by itself from about \d\d:\d\d/);
    expect(screen.getByTestId('map-trip-plan-strip')).toHaveTextContent("Tomorrow's sunrise plan");
    expect(fetchTripPlanUpdate).not.toHaveBeenCalled();
  });

  it('leads with the headline once the opening time has passed', async () => {
    vi.setSystemTime(new Date('2026-05-10T03:00:00Z'));
    fetchTripPlanUpdate.mockResolvedValue(OPENED);
    mount();
    // Both strips carry both sentences: the first alone would not say which place.
    expect(await screen.findAllByText('No change overnight. Sample Tor still looks best, Worth it.')).toHaveLength(2);
  });

  it('offers no time that has already gone by while the update is unread', async () => {
    vi.setSystemTime(new Date('2026-05-10T03:00:00Z'));
    fetchTripPlanUpdate.mockRejectedValue(new Error('offline'));
    mount();
    await act(async () => {});
    const strip = screen.getByTestId('trip-plan-strip');
    expect(strip).toHaveTextContent('See how your places compare');
    expect(strip).not.toHaveTextContent('from about');
  });

  it('goes once the event has passed, until there is something to ask about', async () => {
    // Twenty minutes after sunrise: the rating block is not there yet.
    vi.setSystemTime(new Date('2026-05-10T04:20:00Z'));
    mount();
    await act(async () => {});
    expect(screen.queryByTestId('trip-plan-strip')).not.toBeInTheDocument();
  });

  const noTimes = (over) => useWindowFirstBriefing.mockReturnValue({
    scoreRows: [], briefing: { days: [] }, effectiveReachById: new Map(), origin: null, ...over,
  });

  it('keeps a plan whose event time is unknown until its day is over', async () => {
    noTimes();
    mount();
    expect(await screen.findByTestId('trip-plan-strip')).toHaveTextContent('See how your places compare');
  });

  it.each([
    ['while the forecast is still loading', NOW, 'SUNRISE', { loading: true }, false],
    ['for today\'s sunrise after midday', '2026-05-10T12:00:00Z', 'SUNRISE', {}, false],
    ['for today\'s sunrise in the morning', '2026-05-10T05:00:00Z', 'SUNRISE', {}, true],
    ['for today\'s sunset in the afternoon', '2026-05-10T12:00:00Z', 'SUNSET', {}, true],
    ['for a day gone by', '2026-05-11T08:00:00Z', 'SUNSET', {}, false],
  ])('with no event time, %s', async (_name, now, type, briefing, shown) => {
    vi.setSystemTime(new Date(now));
    noTimes(briefing);
    fetchTripPlans.mockResolvedValue({ plans: [planOf('2026-05-10', type, 1)] });
    mount();
    await act(async () => {});
    expect(Boolean(screen.queryByTestId('trip-plan-strip'))).toBe(shown);
  });
});

describe('the page', () => {
  it('shows the served answer and a card per place, with no amber button before it opens', async () => {
    mount();
    const page = await openPage();
    expect(within(page).getByTestId('trip-plan-headline')).toHaveTextContent('Sample Tor looks best so far, Worth it.');
    expect(within(page).getByTestId('trip-plan-latest')).toHaveTextContent('Latest forecast 12:00 today');
    const cards = within(page).getAllByTestId('trip-plan-card');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('Sample TorWorth it');
    expect(within(cards[0]).queryByTestId('trip-plan-standout')).not.toBeInTheDocument();
    expect(within(page).queryByTestId('trip-plan-go')).not.toBeInTheDocument();
    expect(cards[0]).not.toHaveAttribute('data-best');
    ['Sample Tor', 'Invented Pool'].forEach((name) => {
      expect(within(page).getByRole('link', { name: `Directions to ${name}. Opens maps in a new tab.` }))
        .toHaveAttribute('target', '_blank');
    });
  });

  it('names a Standout place beside its Worth it pill, with no mark before it', async () => {
    fetchTripPlanUpdate.mockResolvedValue({ ...UPDATE, places: [fact(1, 'Sample Tor', 5), fact(2, 'Invented Pool', 3)] });
    mount();
    const page = await openPage();
    const [standout, maybe] = within(page).getAllByTestId('trip-plan-card');
    expect(standout).toHaveTextContent('Sample TorWorth it Standout');
    expect(within(standout).getByTestId('trip-plan-standout').querySelector('.wf-rmark')).toBeNull();
    expect(maybe).toHaveTextContent('Invented PoolMaybe');
    expect(within(maybe).queryByTestId('trip-plan-standout')).not.toBeInTheDocument();
  });

  it('draws one amber button for the best once it has opened', async () => {
    vi.setSystemTime(new Date('2026-05-10T03:00:00Z'));
    fetchTripPlanUpdate.mockResolvedValue(OPENED);
    mount();
    const page = await openPage();
    expect(within(page).getByTestId('trip-plan-go')).toHaveTextContent(/Leave by/);
    expect(within(page).getAllByTestId('trip-plan-card')[0]).toHaveAttribute('data-best', 'true');
    expect(within(page).getAllByTestId('trip-plan-directions')).toHaveLength(1);
  });

  it('redraws every directions link on the open page when the maps app changes', async () => {
    vi.setSystemTime(new Date('2026-05-10T03:00:00Z'));
    fetchTripPlanUpdate.mockResolvedValue(OPENED);
    mount();
    const page = await openPage();
    const hrefs = () => [
      within(page).getByTestId('trip-plan-go').getAttribute('href'),
      within(page).getByTestId('trip-plan-directions').getAttribute('href'),
    ];
    expect(hrefs()).toEqual([
      'https://www.google.com/maps/dir/?api=1&destination=1,2',
      'https://www.google.com/maps/dir/?api=1&destination=3,4',
    ]);
    act(() => setMapsApp('apple'));
    expect(hrefs()).toEqual([
      'https://maps.apple.com/?daddr=1,2&dirflg=d',
      'https://maps.apple.com/?daddr=3,4&dirflg=d',
    ]);
    localStorage.removeItem(MAPS_APP_KEY);
  });

  it('opens the Maps app from every directions link on an iPhone, with no target', async () => {
    vi.setSystemTime(new Date('2026-05-10T03:00:00Z'));
    fetchTripPlanUpdate.mockResolvedValue(OPENED);
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)');
    setMapsApp('apple');
    mount();
    const page = await openPage();
    const links = [within(page).getByTestId('trip-plan-go'), within(page).getByTestId('trip-plan-directions')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'maps://?daddr=1,2&dirflg=d',
      'maps://?daddr=3,4&dirflg=d',
    ]);
    links.forEach((link) => {
      expect(link).not.toHaveAttribute('target');
      expect(link).not.toHaveAttribute('rel');
      expect(link).toHaveAccessibleName(/Opens the Maps app\.$/);
    });
    localStorage.removeItem(MAPS_APP_KEY);
    vi.restoreAllMocks();
  });

  it('closes by its ✕ and shows the places on the map', async () => {
    mount();
    let page = await openPage();
    await act(async () => { fireEvent.click(within(page).getByRole('button', { name: 'Close the plan' })); });
    expect(screen.queryByTestId('trip-plan-page')).not.toBeInTheDocument();
    page = await openPage();
    fireEvent.click(within(page).getByRole('button', { name: 'See on the map' }));
    expect(openMap).toHaveBeenCalledWith({
      window: { date: '2026-05-10', eventType: 'SUNRISE' },
      focus: {
        kind: 'names', showAll: true, focusNames: ['Sample Tor', 'Invented Pool'], focusPoints: [[1, 2], [3, 4]],
      },
      from: expect.any(Function),
    });
    // The map is shut again when focus comes back: its strip is hidden, so This week's takes it.
    expect(openMap.mock.calls[0][0].from()).toBe(screen.getByTestId('trip-plan-strip'));
  });

  it('returns focus to the map view\'s strip while the map is open', async () => {
    mount({ mapOpen: true });
    const page = await openPage();
    fireEvent.click(within(page).getByRole('button', { name: 'See on the map' }));
    expect(openMap.mock.calls[0][0].from()).toBe(screen.getByTestId('map-trip-plan-strip'));
  });

  it('stands down under the guide\'s dialog', async () => {
    const view = mount();
    await openPage();
    view.rerender(<TripPlanProvider on><Shell guideModal /></TripPlanProvider>);
    fireEvent.keyDown(document, { key: 'Escape' });
    const page = screen.getByTestId('trip-plan-page');
    expect(page).toHaveAttribute('inert');
    expect(page).not.toHaveAttribute('aria-modal');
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
    expect(within(cards[0]).getByText('Rating at each forecast')).toBeInTheDocument();
    expect(cards[1]).toHaveTextContent('Poor');
    expect(cards[1]).not.toHaveTextContent(/stood down/i);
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
    const add = await screen.findByRole('button', { name: "Plan Invented Pool for tomorrow's sunrise" });
    await act(async () => { fireEvent.click(add); });
    expect(setTripPlanPlace).toHaveBeenCalledWith('2026-05-10', 'SUNRISE', 2, true);
    expect(screen.getByRole('button', { name: "Planned: Invented Pool for tomorrow's sunrise. Remove from the plan." }))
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
    expect(plannable({ ...at, locationType: ['LANDSCAPE', 'WOODLAND'] }, event, false)).toBe(false);
    expect(plannable({ ...at, locationType: 'WOODLAND' }, event, false)).toBe(false);
    expect(plannable({ ...at, locationType: ['LANDSCAPE'] }, event, false)).toBe(true);
    expect(plannable({ ...at, locationType: undefined }, event, false)).toBe(true);
    expect(plannable({ ...at, solarEventType: ['SUNSET'] }, event, false)).toBe(false);
    expect(plannable({ ...at, solarEventType: ['ALLDAY'] }, event, false)).toBe(true);
    expect(plannable({ ...at, solarEventType: [] }, event, false)).toBe(true);
    expect(plannable({ ...at, solarEventType: ['SUNRISE', 'SUNSET'] }, event, false)).toBe(true);
  });
});
