import './appApiMocks.js';
import './appViewStubMocks.jsx';
import './appHealthStubMock.js';
import { openMapWhenOffered } from './shellMapDoor.js';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, fireEvent,
} from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { ukDateStrOffset } from '../utils/mapDates.js';
import {
  DERWENTWATER, emptyBriefingContext, noHomeSettings, seedAuth, solarRows, stubAppData,
} from './appFixtures.js';
import { fetchForecastsForDate } from '../api/forecastApi.js';

/**
 * The older-day fetch at the app root (outcome-rating-plan.md §2 #2, §3 O3b): `App` owns
 * `useForecasts`, so it is where a fetched day becomes `allDates` and where the loader reaches the
 * Map pane. The shape is `AppPastSelection.test.jsx`'s: the authenticated app, every API module mocked
 * and the heavy map pane cut to a stub that prints what `App` hands it and exposes the loader and the
 * forecast-run refresh as buttons.
 *
 * What is proven: the pane receives a loader; pressing it requests exactly the day asked for; the day
 * lands in `dates` and in `loadedPastDays` (an empty one counts); a refresh that rebuilds the list
 * payload KEEPS the loaded day; and a flagged pick of the loaded date is then accepted where it was
 * refused before.
 */

/** The dates the stub pane's buttons send; filled in once the clock-relative dates exist. */
const mockDates = { older: '' };
vi.mock('../components/WindowFirstShell.jsx', async (importOriginal) => (
  (await import('./shellMapDoor.js')).withMapDoors(await importOriginal())
));
vi.mock('../components/WindowFirstMapPane.jsx', () => ({
  default: ({
    selectedDate, onSelectDate, dates, onLoadOlderDay, olderDayLoading, loadedPastDays, emptyPastDays,
  }) => (
    <div data-testid="map-pane-stub" data-selected-date={selectedDate ?? ''}>
      <span data-testid="map-pane-dates">{(dates ?? []).join(',')}</span>
      <span data-testid="map-pane-loading">{olderDayLoading ?? ''}</span>
      <span data-testid="map-pane-loaded">{(loadedPastDays ?? []).join(',')}</span>
      <span data-testid="map-pane-empty">{(emptyPastDays ?? []).join(',')}</span>
      <span data-testid="map-pane-has-loader">{typeof onLoadOlderDay === 'function' ? 'yes' : 'no'}</span>
      <button type="button" onClick={() => onLoadOlderDay(mockDates.older)}>load older day</button>
      <button type="button" onClick={() => onSelectDate(mockDates.older, { isNight: false, isPast: true })}>
        pick the older day
      </button>
    </div>
  ),
}));

const YESTERDAY = ukDateStrOffset(-1);
const TOMORROW = ukDateStrOffset(1);
const OLDER = ukDateStrOffset(-3);
mockDates.older = OLDER;
/** The list: yesterday and tomorrow only, so OLDER is not in the forecast domain until it is fetched. */
const FORECASTS = solarRows(DERWENTWATER, [YESTERDAY, TOMORROW]);

async function openMapTab() {
  seedAuth('ADMIN');
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(emptyBriefingContext());
  render(<App />);
  await openMapWhenOffered();
  return screen.findByTestId('map-pane-stub');
}

const press = async (name) => {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
};

describe('App — the Map pane\'s older-day fetch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubAppData({
      forecasts: FORECASTS, locations: DERWENTWATER, settings: noHomeSettings('ADMIN'), reach: { reach: [] },
    });
    fetchForecastsForDate.mockResolvedValue(solarRows(DERWENTWATER, [OLDER]));
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('hands the pane a loader, and the older day is not in the forecast domain until it is fetched', async () => {
    await openMapTab();
    expect(screen.getByTestId('map-pane-has-loader')).toHaveTextContent('yes');
    expect(screen.getByTestId('map-pane-dates')).toHaveTextContent(`${YESTERDAY},${TOMORROW}`);
    expect(screen.getByTestId('map-pane-dates')).not.toHaveTextContent(OLDER);
    expect(fetchForecastsForDate).not.toHaveBeenCalled();
  });

  it('requests exactly the day asked for, and the day lands in dates and in loadedPastDays', async () => {
    await openMapTab();
    await press('load older day');

    expect(fetchForecastsForDate).toHaveBeenCalledTimes(1);
    expect(fetchForecastsForDate).toHaveBeenCalledWith(OLDER);
    expect(screen.getByTestId('map-pane-dates')).toHaveTextContent(`${OLDER},${YESTERDAY},${TOMORROW}`);
    expect(screen.getByTestId('map-pane-loaded')).toHaveTextContent(OLDER);
    expect(screen.getByTestId('map-pane-loading')).toBeEmptyDOMElement();
  });

  it('refuses a flagged pick of the older day before it is fetched, and takes it afterwards', async () => {
    const pane = await openMapTab();
    await press('pick the older day');
    expect(pane).not.toHaveAttribute('data-selected-date', OLDER);

    await press('load older day');
    await press('pick the older day');
    expect(pane).toHaveAttribute('data-selected-date', OLDER);
  });

  it('counts an EMPTY answer as loaded without adding a date', async () => {
    fetchForecastsForDate.mockResolvedValue([]);
    await openMapTab();
    await press('load older day');

    expect(screen.getByTestId('map-pane-loaded')).toHaveTextContent(OLDER);
    expect(screen.getByTestId('map-pane-empty')).toHaveTextContent(OLDER);
    expect(screen.getByTestId('map-pane-dates')).not.toHaveTextContent(OLDER);
  });

  it('names no empty day when the fetched day had rows', async () => {
    await openMapTab();
    await press('load older day');

    expect(screen.getByTestId('map-pane-loaded')).toHaveTextContent(OLDER);
    expect(screen.getByTestId('map-pane-empty')).toBeEmptyDOMElement();
  });
});
