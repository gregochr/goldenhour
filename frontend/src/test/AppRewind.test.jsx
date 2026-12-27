import './appApiMocks.js';
import './appViewStubMocks.jsx';
import './appHealthStubMock.js';
import './appHandoffPaneMock.jsx';
import { mapOffered, openMapWhenOffered, pressMenuRow } from './shellMapDoor.js';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { ukDateStr, ukDateStrOffset } from '../utils/mapDates.js';
import { getRewind, setRewind } from '../utils/rewind.js';
import {
  DERWENTWATER, emptyBriefingContext, noHomeSettings, seedAuth, solarRows, stubAppData,
} from './appFixtures.js';
import { fetchForecasts } from '../api/forecastApi.js';
import { fetchTripPlans } from '../api/tripPlanApi.js';

vi.mock('../api/tripPlanApi.js', () => ({
  fetchTripPlans: vi.fn(() => Promise.resolve({ plans: [] })), setTripPlanPlace: vi.fn(), fetchTripPlanUpdate: vi.fn(),
}));

/**
 * The rewind at the app root (`RewindGate` in `App.jsx`): the pill, who sees it, what a change
 * does to the mounted app, and the window the Map tab is handed.
 *
 * Mocks: `appApiMocks.js` for every API module the authenticated app fetches from, the briefing context
 * stubbed (its real provider is exercised by its own suites) and the heavy map pane cut down to a stub
 * that prints the two props this file reads.
 */

const TOMORROW = ukDateStrOffset(1);

const REWIND_TO = '2026-10-04T04:58:00Z';
/**
 * YESTERDAY on the UK calendar, and noon that day as the rewind instant: a date `resolveMapDate`'s
 * never-past rule refuses on the live clock and admits only because `todayStr` is rewound. (A
 * rewind to any date on or after the real today would pass that rule trivially and prove nothing.)
 */
const YESTERDAY = ukDateStrOffset(-1);
const YESTERDAY_NOON = `${YESTERDAY}T12:00:00Z`;

function renderApp(role) {
  seedAuth(role);
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(emptyBriefingContext());
  return render(<App />);
}

async function openMapTab() {
  await openMapWhenOffered();
  return screen.findByTestId('map-pane-stub');
}

describe('App — the admin rewind', () => {
  beforeEach(() => {
    // Operations is open exactly while the address says `#manage`: no test starts on another's address.
    window.history.replaceState(null, '', '/');
    vi.clearAllMocks();
    stubAppData({
      forecasts: solarRows(DERWENTWATER, [TOMORROW]), locations: DERWENTWATER, settings: noHomeSettings('ADMIN'), reach: { reach: [] },
    });
  });

  afterEach(() => {
    act(() => setRewind(null));
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('asks for the reader\'s plans when live, and never while rewound', async () => {
    setRewind(REWIND_TO);
    renderApp('ADMIN');
    await mapOffered();
    expect(fetchTripPlans).not.toHaveBeenCalled();
    act(() => setRewind(null));
    await waitFor(() => expect(fetchTripPlans).toHaveBeenCalled());
  });

  it('live, there is no pill', async () => {
    renderApp('ADMIN');
    await mapOffered();
    expect(screen.queryByTestId('rewind-pill')).toBeNull();
  });

  it('rewound, an admin sees the pill naming the moment, and Back to live clears the rewind and remounts the app', async () => {
    renderApp('ADMIN');
    await mapOffered();
    const forecastFetchesBefore = fetchForecasts.mock.calls.length;

    act(() => setRewind(REWIND_TO, { date: TOMORROW, eventType: 'SUNRISE' }));

    const pill = await screen.findByTestId('rewind-pill');
    expect(pill).toHaveTextContent('Rewound to Sun 4 Oct, 05:58 UK');
    // In the banner block above the page, never floating over the map frame.
    expect(pill.className).not.toMatch(/\bfixed\b/);
    expect(pill.parentElement).toContainElement(screen.getByTestId('rewind-pill'));
    // The remount is the mechanism: a fresh `useForecasts` fetches again (and so does everything
    // else that reads the clock once at mount).
    await waitFor(() => expect(fetchForecasts.mock.calls.length).toBeGreaterThan(forecastFetchesBefore));

    await act(async () => { fireEvent.click(screen.getByTestId('rewind-pill-exit')); });

    expect(getRewind()).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('rewind-pill')).toBeNull());
  });

  it('the pill stays above the Operations view — the view the rewind is set from, and the way back from it', async () => {
    act(() => setRewind(REWIND_TO));
    renderApp('ADMIN');
    await screen.findByTestId('masthead-menu-button');
    pressMenuRow('masthead-menu-operations');

    await screen.findByTestId('manage-stub');
    expect(screen.getByTestId('rewind-pill')).toHaveTextContent('Rewound to Sun 4 Oct, 05:58 UK');
    expect(screen.getByTestId('rewind-pill-exit')).toBeInTheDocument();
  });

  it('the rewind\'s window — yesterday\'s sunrise — is handed to the Map tab as an explicit, lens-free selection on a date the live clock would refuse', async () => {
    // Sanity: on the live clock yesterday IS past, so the never-past rule would drop it.
    expect(YESTERDAY < ukDateStr(new Date())).toBe(true);
    fetchForecasts.mockResolvedValue(solarRows(DERWENTWATER, [YESTERDAY]));
    act(() => setRewind(YESTERDAY_NOON, { date: YESTERDAY, eventType: 'SUNRISE' }));
    renderApp('ADMIN');

    const pane = await openMapTab();
    const handoff = JSON.parse(screen.getByTestId('map-pane-handoff').textContent);
    expect(handoff).toEqual({
      source: 'map', eventType: 'SUNRISE', date: YESTERDAY, locationName: null, nonce: -1,
    });
    expect(handoff).not.toHaveProperty('minRating');
    expect(handoff).not.toHaveProperty('region');
    expect(pane).toHaveAttribute('data-selected-date', YESTERDAY);
  });

  it('a rewind ends with the authenticated tree — unmounting the app clears it', async () => {
    act(() => setRewind(REWIND_TO));
    const { unmount } = renderApp('ADMIN');
    await screen.findByTestId('rewind-pill');

    unmount();

    expect(getRewind()).toBeNull();
  });

  it('a rewind with no focus hands the Map tab nothing', async () => {
    act(() => setRewind(REWIND_TO));
    renderApp('ADMIN');

    await openMapTab();
    expect(screen.getByTestId('map-pane-handoff')).toHaveTextContent('none');
  });

  it('a non-admin never sees the pill, whatever the store holds', async () => {
    act(() => setRewind(REWIND_TO));
    renderApp('PRO_USER');
    await mapOffered();
    expect(screen.queryByTestId('rewind-pill')).toBeNull();
  });
});
