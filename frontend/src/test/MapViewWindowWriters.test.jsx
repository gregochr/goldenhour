/**
 * `MapView` — the writers of the window on screen (`hooks/useMapWindow.js`): what each way of choosing a window does
 * besides moving the pill. Written before the move (mapview-split-plan.md M15).
 */
import { mapViewState } from './mapViewMocks.jsx';

import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import MapView from '../components/MapView.jsx';
import { getAuroraForecastResults } from '../api/auroraApi.js';
import { setRewind } from '../utils/rewind.js';
import {
  auroraBlock, night, readyNights, switchSequence,
} from './nightFixtures.js';

const YESTERDAY = '2026-01-14';
const TODAY = '2026-01-15';
const TOMORROW = '2026-01-16';
const LATER = '2026-01-17';
/** A night beyond the forecast's own dates: its row is offered, and `App` would refuse it. */
const BEYOND = '2026-01-20';
/** Served nights that each carry an aurora block. */
const auroraNights = (...dates) => readyNights(dates.map((d) => night(d, { aurora: auroraBlock() })));

const slot = (date, hour) => ({
  rating: 4, solarEventTime: `${date}T${hour}:00`, fierySkyPotential: 70, goldenHourPotential: 60,
});
const place = (dates) => ({
  id: 1,
  name: 'Bamburgh',
  lat: 55.61,
  lon: -1.71,
  regionName: 'North East',
  locationType: ['LANDSCAPE'],
  forecastsByDate: new Map(dates.map((d) => [d, { sunrise: slot(d, '08:12'), sunset: slot(d, '16:12') }])),
});
const SPOT = { id: 1, name: 'Bamburgh', lat: 55.61, lng: -1.71, rid: 'North East', regionName: 'North East' };
const heatWindow = (date, targetType) => ({
  key: `${date}:${targetType}`, date, targetType, label: `${date} ${targetType}`, time: '16:12', bestRating: 4, conf: 1,
});
const heatWith = (windows) => ({
  enabled: true,
  hasHome: false,
  spots: [SPOT],
  areaSpots: [SPOT],
  pointsByKey: new Map(),
  windows,
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[54.3, -3.4], [55.7, -1.3]],
  tideByWindow: new Map(),
});

let view;
let props;
async function mount(over = {}) {
  props = {
    locations: [place([TODAY, TOMORROW])],
    date: TODAY,
    autoEventType: 'SUNSET',
    forecastDates: [TODAY, TOMORROW],
    heat: heatWith([heatWindow(TODAY, 'SUNSET'), heatWindow(TOMORROW, 'SUNRISE')]),
    ...over,
  };
  await act(async () => { view = render(<MapView {...props} />); });
}
async function update(over) {
  props = { ...props, ...over };
  await act(async () => { view.rerender(<MapView {...props} />); });
}
const click = (element) => act(async () => { fireEvent.click(element); });
/** Presses the row `id` in the window control, switching to the Sun or Night sequence that lists it first. */
async function pickRow(id) {
  await switchSequence(id.startsWith('night:') ? 'night' : 'sun');
  await click(screen.getByTestId('wf-win-pill'));
  await click(screen.getAllByTestId('wf-win-row').find((row) => row.getAttribute('data-ev-id') === id));
}
const pill = () => screen.getByTestId('wf-win-pill');

/** The two ways a row becomes the window: the reader's own press, and a choice followed for them. */
const ROUTES = [
  ['a row pressed in the window control', (date, eventType) => pickRow(
    eventType === 'AURORA' ? `night:${date}` : `solar:${date}:${eventType}`,
  )],
  ['an Ask choice followed', (date, eventType) => update({ askWindow: { date, eventType, nonce: 1 } })],
];

beforeEach(() => {
  mapViewState.role = 'PRO_USER';
  mapViewState.isMobile = false;
  localStorage.clear();
  vi.mocked(getAuroraForecastResults).mockReset().mockResolvedValue([]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T07:00:00Z`));
});
afterEach(() => { setRewind(null); vi.useRealTimers(); localStorage.clear(); });

describe('MapView window: the first event', () => {
  it('opens on sunrise when today has a sunrise ahead and the forecast names no event', async () => {
    const morning = {
      ...place([]),
      forecastsByDate: new Map([[TODAY, { sunrise: slot(TODAY, '08:12'), sunset: null }]]),
    };
    await mount({ locations: [morning], autoEventType: null, heat: heatWith([heatWindow(TODAY, 'SUNRISE')]) });
    expect(pill()).toHaveTextContent('Sunrise');
  });
});

describe('MapView window: the first event under Rewind and on a phone', () => {
  it('reads the rewound clock: a sunrise gone today is still ahead at the instant rewound to', async () => {
    vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
    setRewind(`${TODAY}T07:00:00Z`);
    const morning = {
      ...place([]),
      forecastsByDate: new Map([[TODAY, { sunrise: slot(TODAY, '08:12'), sunset: null }]]),
    };
    await mount({ locations: [morning], autoEventType: null, heat: heatWith([heatWindow(TODAY, 'SUNRISE')]) });
    expect(pill()).toHaveTextContent('Sunrise');
  });

  it('a row picked in the phone\'s sheet stands when the forecast names another event later', async () => {
    mapViewState.isMobile = true;
    await mount();
    await click(screen.getByTestId('wf-map-peek-btn-win'));
    await click(screen.getAllByTestId('wf-map-peek-win-row')
      .find((row) => row.getAttribute('data-ev-id') === `solar:${TODAY}:SUNSET`));
    await update({ autoEventType: 'SUNRISE' });
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Sunset');
  });
});

describe('MapView window: a window the reader or Ask chose', () => {
  it.each(ROUTES)('%s stands when the forecast names another event later', async (_name, choose) => {
    await mount();
    await choose(TODAY, 'SUNSET');
    await update({ autoEventType: 'SUNRISE' });
    expect(pill()).toHaveTextContent('Sunset');
  });

  it.each(ROUTES)('%s leaves a night kept here behind', async (_name, choose) => {
    await mount({ autoEventType: 'AURORA', nights: auroraNights(TODAY, BEYOND) });
    await pickRow(`night:${BEYOND}`);
    expect(pill()).not.toHaveTextContent('Tonight');
    await choose(TODAY, 'AURORA');
    expect(pill()).toHaveTextContent('Tonight');
  });

  it.each(ROUTES)('%s spends a topic door still waiting for its topics', async (_name, choose) => {
    const dust = { type: 'DUST', label: 'Dust', date: TODAY, eventType: 'SUNSET', regions: ['North East'],
      locationNames: ['Bamburgh'] };
    await mount({
      planHandoff: { source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, nonce: 7, topicType: 'DUST' },
    });
    await choose(TODAY, 'SUNSET');
    await update({ hotTopics: [dust] });
    expect(screen.getByTestId('wf-topic-chip-DUST')).toHaveAttribute('aria-pressed', 'false');
  });

  it('a row of another kind turns the admin "unknown" lens off', async () => {
    mapViewState.role = 'ADMIN';
    const unrated = { ...place([]), id: 2, name: 'Alnmouth' };
    await mount({ locations: [place([TODAY, TOMORROW]), unrated] });
    await click(screen.getByTestId('wf-filters-chip'));
    await click(screen.getByRole('button', { name: '? unknown' }));
    expect(screen.getByRole('button', { name: '? unknown' })).toHaveClass('on');
    await pickRow(`solar:${TOMORROW}:SUNRISE`);
    await click(screen.getByTestId('wf-filters-chip'));
    expect(screen.getByRole('button', { name: '? unknown' })).not.toHaveClass('on');
  });

  it('an Ask choice of a window that has passed is handed to App as past', async () => {
    const onSelectDate = vi.fn();
    await mount({
      locations: [place([YESTERDAY, TODAY])],
      forecastDates: [YESTERDAY, TODAY],
      pastSolarWindows: [{ date: YESTERDAY, targetType: 'SUNSET', earliestEventTime: `${YESTERDAY}T16:12:00` }],
      onSelectDate,
    });
    onSelectDate.mockClear();
    await update({ askWindow: { date: YESTERDAY, eventType: 'SUNSET', nonce: 1 } });
    expect(onSelectDate).toHaveBeenCalledWith(YESTERDAY, { isNight: false, isPast: true });
  });

  it('an Ask choice of a window from a day that has gone is not followed, though the briefing still serves it', async () => {
    const onSelectDate = vi.fn();
    await mount({ heat: heatWith([heatWindow(YESTERDAY, 'SUNRISE'), heatWindow(TODAY, 'SUNSET')]), onSelectDate });
    onSelectDate.mockClear();
    await update({ askWindow: { date: YESTERDAY, eventType: 'SUNRISE', nonce: 1 } });
    expect(onSelectDate).not.toHaveBeenCalled();
    expect(pill()).toHaveTextContent('Sunset');
  });
});

describe('MapView window: the date moving under a night kept here', () => {
  const askTodaysSunset = () => update({ askWindow: { date: TODAY, eventType: 'SUNSET', nonce: 1 } });
  it.each([
    ['a pick which moved the date', () => pickRow(`solar:${TOMORROW}:SUNRISE`), TOMORROW],
    ['a pick which left the date where it was', () => pickRow(`solar:${TODAY}:SUNSET`), TODAY],
    ['an Ask choice which left the date where it was', askTodaysSunset, TODAY],
  ])('drops the night when the date returns to that of %s', async (_name, first, firstDate) => {
    const forecastDates = [TODAY, TOMORROW, LATER];
    await mount({
      nights: auroraNights(TODAY, TOMORROW, LATER, BEYOND),
      locations: [place(forecastDates)],
      forecastDates,
      onSelectDate: (date) => { props = { ...props, date }; },
    });
    await first();
    await update({});
    await update({ date: LATER });
    await pickRow(`night:${BEYOND}`);
    vi.mocked(getAuroraForecastResults).mockClear();
    await update({ date: firstDate });
    expect(getAuroraForecastResults).toHaveBeenCalledWith(firstDate);
  });
});

// The parent answers `onSelectDate` in its own time, so these tests move `date` by hand.
describe('MapView window: the parent\'s date arriving after a night was kept here', () => {
  const forecastDates = [TODAY, TOMORROW, LATER];
  const mountWithNightBeyond = () => mount({
    nights: auroraNights(TODAY, TOMORROW, LATER, BEYOND), locations: [place(forecastDates)], forecastDates,
  });

  it.each([
    ['a pick', () => pickRow(`solar:${TOMORROW}:SUNRISE`)],
    ['an Ask choice', () => update({ askWindow: { date: TOMORROW, eventType: 'SUNRISE', nonce: 1 } })],
  ])('keeps a night picked since when the date of %s arrives late', async (_name, first) => {
    await mountWithNightBeyond();
    await first();
    await pickRow(`night:${BEYOND}`);
    const night = pill().textContent;
    await update({ date: TOMORROW });
    expect(pill().textContent).toBe(night);
  });

  it('drops the night for a date from elsewhere, though an earlier pick was never answered', async () => {
    await mountWithNightBeyond();
    await pickRow(`solar:${TOMORROW}:SUNRISE`);
    await pickRow(`night:${BEYOND}`);
    vi.mocked(getAuroraForecastResults).mockClear();
    await update({ date: LATER });
    expect(getAuroraForecastResults).toHaveBeenCalledWith(LATER);
  });
});

describe('MapView window: a solar window the parent would not accept', () => {
  it('leaves the map on the date it was given', async () => {
    await mount({ heat: heatWith([heatWindow(YESTERDAY, 'SUNRISE'), heatWindow(TODAY, 'SUNSET')]) });
    await pickRow(`solar:${YESTERDAY}:SUNRISE`);
    expect(pill()).toHaveTextContent('Sunrise');
    expect(pill()).toHaveTextContent('Today');
  });
});
