/**
 * The place card's content through its docked host (`MapPlacePanel`, one-place-card-plan.md §5): the row of windows and
 * its steps, the cell that restates the headline in every state, the Pro figures and the Lite door, and what a travel
 * day or a place outside the reader's picks may show. The pure rules are `placeCard.test.js`.
 *
 * <p>What breaks if these fail: a reader on one place loses their place when they step a window, a cell contradicts
 * the line above it, or a Lite reader is shown a Pro figure.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { buildScoreIndex } from '../utils/locationSheet.js';
import { OFF_TRIP_PLANS, TripPlanContext } from '../context/TripPlanContext.jsx';
import {
  LOCATION, SUNSET_EVENT, TODAY, makeMap, scoreRow,
} from './placePanelKit.jsx';

let currentMap = null;
vi.mock('../api/forecastApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getForecastDetail: vi.fn().mockResolvedValue({
    solarEventTime: '2026-06-15T21:10:00', nextHighTideTime: '2026-06-15T21:55:00',
  }),
}));
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import MapPlacePanel from '../components/map/MapPlacePanel.jsx';

const SUNRISE = {
  id: 'solar:2026-06-16:SUNRISE', kind: 'solar', eventType: 'SUNRISE', date: '2026-06-16', time: '04:30', badges: [],
};
const LATER = {
  id: 'solar:2026-06-16:SUNSET', kind: 'solar', eventType: 'SUNSET', date: '2026-06-16', time: '21:45', badges: [],
};
const ROWS = [SUNSET_EVENT, SUNRISE, LATER];
const RATINGS = { [SUNSET_EVENT.id]: 4, [SUNRISE.id]: 2, [LATER.id]: 5 };

const TIDE = {
  state: 'HIGH', aligned: true, good: true, onTheLight: true, tideMatch: 82, skyRating: 4, slotRating: 5,
  fitPhrase: 'high water · HW 21:00 · 10m before sunset',
};

beforeEach(() => { currentMap = makeMap(); });
afterEach(() => { currentMap = null; document.body.innerHTML = ''; vi.clearAllMocks(); });

function card(props = {}) {
  return (
    <MapPlacePanel
      location={LOCATION}
      event={SUNSET_EVENT}
      rating={4}
      ratingKnown
      scoresKnown
      evRows={ROWS}
      ratingFor={(_, row) => RATINGS[row.id] ?? null}
      userRole="PRO_USER"
      {...props}
    />
  );
}

async function mount(props = {}) {
  let result;
  await act(async () => { result = render(card(props)); });
  return result;
}

const cells = () => screen.getAllByTestId('map-callout-window');
const current = () => cells().find((c) => c.getAttribute('aria-current') === 'true');
const prev = () => screen.getByTestId('map-callout-window-prev');
const next = () => screen.getByTestId('map-callout-window-next');

describe('the window row of a planned place', () => {
  it('ticks the planned window of the place on the card', async () => {
    const trips = {
      ...OFF_TRIP_PLANS,
      isPlanned: (date, type, id) => id === LOCATION.id && date === SUNSET_EVENT.date && type === 'SUNSET',
    };
    await act(async () => { render(<TripPlanContext.Provider value={trips}>{card()}</TripPlanContext.Provider>); });
    expect(screen.getAllByTestId('map-callout-planned')).toHaveLength(1);
    expect(current()).toHaveAccessibleName(/in your plan$/);
  });
});

describe('the window row', () => {
  it('names every cell, marks the window on screen, and dots the best one', async () => {
    await mount();
    const shown = (c) => [...c.querySelectorAll('[aria-hidden="true"]')].map((el) => el.textContent).join('');
    expect(cells().map(shown)).toEqual(['Mon ☾4★', 'Tue ☀2★', 'Tue ☾5★']);
    expect(current()).toHaveAccessibleName('Mon sunset, 4 stars');
    expect(screen.getByRole('button', { name: 'Tue sunset, 5 stars, best here' })).toContainElement(
      screen.getByTestId('map-callout-best-dot'),
    );
    expect(screen.getByRole('group', { name: 'Sunrises and sunsets here' })).toBeInTheDocument();
  });

  it('steps with the arrows, keeping the filters and saying the new window', async () => {
    const onSelectEv = vi.fn();
    await mount({ onSelectEv });
    expect(prev()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(prev());
    expect(onSelectEv).not.toHaveBeenCalled();
    expect(next()).toHaveAccessibleName('Next window here');
    fireEvent.click(next());
    expect(onSelectEv).toHaveBeenCalledWith(SUNRISE, { keepFilters: true });
    expect(screen.getByTestId('map-callout-window-said')).toHaveTextContent('Tue sunrise, 2 stars');
  });

  it('disables the next arrow at the last window and steps back from it', async () => {
    const onSelectEv = vi.fn();
    await mount({ event: LATER, rating: 5, onSelectEv });
    expect(next()).toHaveAttribute('aria-disabled', 'true');
    expect(prev()).toHaveAccessibleName('Previous window here');
    fireEvent.click(prev());
    expect(onSelectEv).toHaveBeenCalledWith(SUNRISE, { keepFilters: true });
  });

  it('a press on a cell picks it; a press on the cell already on screen does nothing', async () => {
    const onSelectEv = vi.fn();
    await mount({ onSelectEv });
    fireEvent.click(current());
    expect(onSelectEv).not.toHaveBeenCalled();
    fireEvent.click(cells()[2]);
    expect(onSelectEv).toHaveBeenCalledWith(LATER, { keepFilters: true });
  });

  it.each([
    ['still loading', { rating: null, ratingKnown: false }, 'Loading…', '…'],
    ['failed and asking again', { rating: null, ratingKnown: false, ratingRetrying: true }, 'Couldn’t load', '…'],
    ['answered with no score', { rating: null }, 'Not scored yet', 'Not scored yet'],
    ['outside the reader\'s picks', { rating: null, outsidePicks: true }, 'Outside your sub-regions', '—'],
    ['on a travel day', { travelDay: true }, 'Not forecast', 'Not forecast'],
    ['a past window with no score', { rating: null, event: { ...SUNSET_EVENT, past: true } }, 'Not scored', 'Not scored'],
  ])('the cell and the headline agree when %s', async (_, props, headline, cellText) => {
    await mount(props);
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(headline);
    expect(current()).toHaveTextContent(cellText);
    expect(current()).not.toHaveTextContent('★');
  });

  it('on a wildlife hide, says comfort only in both places', async () => {
    await mount({ location: { ...LOCATION, locationType: ['WILDLIFE'] }, rating: null, ratingFor: () => null });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Comfort only');
    expect(current()).toHaveAccessibleName('Mon sunset, comfort only');
    expect(current()).toHaveTextContent('—');
  });
});

describe('the Pro figures', () => {
  const scoreIndex = buildScoreIndex([scoreRow()]);

  it('gives Pro the two scores, the tide match with its served phrase, and the breakdown', async () => {
    await mount({
      rating: 5, scoreIndex, tideOnLight: TIDE, location: { ...LOCATION, tideType: ['HIGH'] },
    });
    const scores = screen.getByTestId('map-callout-scores');
    expect(within(scores).getByTestId('map-callout-fiery')).toHaveTextContent('70');
    expect(within(scores).getByTestId('map-callout-golden')).toHaveTextContent('65');
    expect(within(scores).getByTestId('map-callout-tide-match')).toHaveTextContent('82');
    expect(screen.getByTestId('map-callout-tide-fit')).toHaveTextContent(TIDE.fitPhrase);
    expect(screen.getByTestId('map-callout-breakdown')).toHaveTextContent('4★ sky · tide on the light +1');
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
  });

  it('gives a Lite reader one door and none of the figures', async () => {
    await mount({
      rating: 5, userRole: 'LITE_USER', scoreIndex, tideOnLight: TIDE, location: { ...LOCATION, tideType: ['HIGH'] },
    });
    expect(screen.getAllByTestId('map-callout-scores-door')).toHaveLength(1);
    expect(screen.queryByTestId('map-callout-scores')).toBeNull();
    expect(screen.queryByTestId('map-callout-breakdown')).toBeNull();
    expect(screen.queryByText(TIDE.fitPhrase)).toBeNull();
  });

  it.each([
    ['a past window', { event: { ...SUNSET_EVENT, past: true } }],
    ['a travel day', { travelDay: true }],
    ['a night window', {
      event: {
        id: `astro:${TODAY}:ASTRO`, kind: 'astro', eventType: 'ASTRO', date: TODAY, badges: [],
      },
    }],
  ])('offers no scores and no door on %s', async (_, props) => {
    await mount({ scoreIndex, tideOnLight: TIDE, ...props });
    expect(screen.queryByTestId('map-callout-scores')).toBeNull();
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
    await mount({ userRole: 'LITE_USER', ...props });
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
  });

  it('shows no stale figure or reason on a travel day, and says why', async () => {
    await mount({ travelDay: true, scoreIndex });
    expect(screen.getByTestId('map-callout-travel-day')).toHaveTextContent('travel day');
    expect(screen.queryByTestId('map-callout-reason')).toBeNull();
  });

  it('keeps the outside-picks block above the topics, with no scores for a place outside', async () => {
    await mount({ rating: null, outsidePicks: true, userRole: 'LITE_USER' });
    const block = screen.getByTestId('map-callout-outside');
    expect(within(block).getByTestId('map-callout-outside-text')).toHaveTextContent(LOCATION.name);
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
    expect(block.compareDocumentPosition(screen.getByTestId('map-callout-topics'))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('one tide statement on the card', () => {
  const coast = {
    ...LOCATION,
    tideType: ['HIGH'],
    forecastsByDate: new Map([[TODAY, { sunset: { id: 41 } }]]),
  };

  it.each([
    ['the Tide match subline is shown: no rising-tide badge', TIDE, false],
    ['there is no tide match (an old briefing): the badge stays', { ...TIDE, tideMatch: undefined }, true],
  ])('%s', async (_, tideOnLight, badged) => {
    await mount({ location: coast, tideOnLight });
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('map-callout-fact-rising-tide') != null).toBe(badged);
  });
});

describe('focus and scroll in the window row', () => {
  const sunriseCell = () => cells()[1];

  it('rescues focus to the close button when the focused cell leaves the row', async () => {
    const view = await mount();
    act(() => sunriseCell().focus());
    await act(async () => { view.rerender(card({ evRows: [SUNSET_EVENT, LATER] })); });
    expect(document.activeElement).toBe(screen.getByTestId('map-callout-close'));
  });

  it('takes no focus while the focused cell stays in the row', async () => {
    const view = await mount();
    const cell = sunriseCell();
    act(() => cell.focus());
    await act(async () => { view.rerender(card({ evRows: [SUNSET_EVENT, SUNRISE] })); });
    expect(document.activeElement).toBe(cell);
  });

  it.each([
    ['the Next arrow', next],
    ['a cell', sunriseCell],
  ])('keeps focus on %s through the step it asked for', async (_, get) => {
    const view = await mount();
    const control = get();
    act(() => control.focus());
    fireEvent.click(control);
    await act(async () => { view.rerender(card({ event: SUNRISE, rating: 2 })); });
    expect(document.activeElement).toBe(control);
  });

  it('scrolls the row so the window on screen shows, the one before it whole', async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft');
    Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
      configurable: true,
      get() { return this.dataset.evId ? [...this.parentElement.children].indexOf(this) * 60 : 0; },
    });
    try {
      await mount({ event: LATER, rating: 5 });
      expect(cells()[0].parentElement.scrollLeft).toBe(60);
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'offsetLeft', original);
      else delete HTMLElement.prototype.offsetLeft;
    }
  });
});

describe('a step to a window still loading', () => {
  const said = () => screen.getByTestId('map-callout-window-said').textContent;
  const loading = {
    rating: null, ratingKnown: false, scoresKnown: false, ratingFor: () => null,
  };

  it('announces the answer once when it arrives for the window on screen', async () => {
    const view = await mount(loading);
    fireEvent.click(next());
    expect(said()).toBe('Tue sunrise, loading');
    const arrived = { ...loading, event: SUNRISE };
    await act(async () => { view.rerender(card(arrived)); });
    expect(said()).toBe('Tue sunrise, loading');
    await act(async () => { view.rerender(card({ ...arrived, rating: 2, ratingKnown: true })); });
    expect(said()).toBe('Tue sunrise, 2 stars');
    await act(async () => { view.rerender(card({ ...arrived, rating: 3, ratingKnown: true })); });
    expect(said()).toBe('Tue sunrise, 2 stars');
  });

  it('says nothing for a window the reader has already stepped away from', async () => {
    const view = await mount(loading);
    fireEvent.click(next());
    await act(async () => { view.rerender(card({ ...loading, event: LATER, rating: 5, ratingKnown: true })); });
    expect(said()).toBe('Tue sunrise, loading');
  });
});

describe('the unrated words', () => {
  const unrated = (displayVerdict) => ({
    rating: null,
    ratingFor: () => null,
    scoreIndex: buildScoreIndex([scoreRow({ rating: null, displayVerdict })]),
  });

  it('says "Not rated in this window" in the headline only, once the ratings are in', async () => {
    await mount(unrated('UNRATED'));
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Not rated in this window$/);
    expect(current()).toHaveTextContent('Not rated');
    expect(current()).not.toHaveTextContent('in this window');
  });

  it.each([
    ['stood down', unrated('STAND_DOWN'), 'Stood down'],
    ['still loading', { ...unrated('UNRATED'), ratingKnown: false }, 'Loading…'],
  ])('keeps its own words when %s', async (_, props, words) => {
    await mount(props);
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(words);
    expect(screen.getByTestId('map-callout-score')).not.toHaveTextContent('in this window');
  });

  it('shows no Pro door to a role it does not know', async () => {
    await mount({ userRole: null, rating: 5 });
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
    await mount({ userRole: 'SOMETHING_NEW', rating: 5 });
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
    expect(screen.queryByTestId('map-callout-scores')).toBeNull();
  });
});
