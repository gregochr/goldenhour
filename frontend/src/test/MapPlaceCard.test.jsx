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
import { buildRegionGlossIndex } from '../utils/mapCallout.js';
import { buildScoreIndex } from '../utils/locationSheet.js';
import {
  SCORE_WORDS, STANDOUT_WORD, TIDE_WORDS, VERDICT_WORDS,
} from '../utils/verdictWords.js';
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
  state: 'HIGH', aligned: true, good: true, onTheLight: true, skyRating: 4, slotRating: 5,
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
    expect(cells().map(shown)).toEqual(['Mon ☾', 'Tue ☀', 'Tue ☾']);
    expect(cells().map((c) => c.querySelector('.wf-rmark').dataset.mark)).toEqual(['worth-it', 'poor', 'standout']);
    expect(current()).toHaveAccessibleName('Mon sunset, Worth it');
    expect(screen.getByRole('button', { name: 'Tue sunset, Worth it, Standout, best here' })).toContainElement(
      screen.getByTestId('map-callout-best-dot'),
    );
    expect(screen.getByRole('group', { name: 'Sunrises and sunsets here' })).toBeInTheDocument();
  });

  it('keeps stars, and no mark, in a past window\'s cell and verdict', async () => {
    const past = { ...SUNSET_EVENT, past: true };
    await mount({ event: past, evRows: [past, SUNRISE] });
    expect(current()).toHaveAccessibleName('Mon sunset, 4 stars');
    expect(current()).toHaveTextContent('4★');
    expect(current().querySelector('.wf-rmark')).toBeNull();
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^4★ Worth it$/);
  });

  const nightOf = (eventType, kind, prefix) => ({
    id: `${prefix}:2026-06-15`, kind, eventType, date: TODAY, time: '22:00', badges: [],
  });

  it('says an aurora night\'s 5 as Worth it, Standout in its cell and verdict (N1, N10)', async () => {
    const night = nightOf('AURORA', 'aur', 'aur');
    await mount({
      event: night,
      evRows: [night],
      rating: 5,
      auroraResultsByDate: new Map([[TODAY, [{ locationName: LOCATION.name, stars: 5 }]]]),
    });
    expect(current()).toHaveAccessibleName(`Mon aurora, ${VERDICT_WORDS.WORTH_IT}, ${STANDOUT_WORD}`);
    expect(current().querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'standout');
    expect(current()).not.toHaveTextContent('★');
    expect(screen.getByTestId('map-callout-score'))
      .toHaveTextContent(new RegExp(`^${VERDICT_WORDS.WORTH_IT} ${STANDOUT_WORD}$`));
    expect(screen.getByTestId('map-callout-score').querySelector('.wf-rmark')).toBeNull();
  });

  it('says an astro night\'s 5 as plain Worth it, with no Standout anywhere (N10)', async () => {
    const night = nightOf('ASTRO', 'astro', 'astro');
    await mount({
      event: night,
      evRows: [night],
      rating: 5,
      astroConditionsByDate: new Map([[TODAY, [{ locationName: LOCATION.name, stars: 5 }]]]),
    });
    expect(current()).toHaveAccessibleName(`Mon astro, ${VERDICT_WORDS.WORTH_IT}`);
    expect(current().querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'worth-it');
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(new RegExp(`^${VERDICT_WORDS.WORTH_IT}$`));
    expect(screen.getByTestId('map-callout')).not.toHaveTextContent(STANDOUT_WORD);
  });

  it('says the word in the pill, with Standout beside it only at 5 and no mark before it', async () => {
    const { unmount } = await mount({ rating: 5 });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Worth it Standout$/);
    expect(screen.getByTestId('map-callout-score').querySelector('.wf-rmark')).toBeNull();
    unmount();
    await mount({ rating: 4 });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Worth it$/);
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
    expect(screen.getByTestId('map-callout-window-said')).toHaveTextContent('Tue sunrise, Poor');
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

  it('gives Pro the two scores and the tide as words, with the served phrase', async () => {
    await mount({
      rating: 5, scoreIndex, tideOnLight: TIDE, location: { ...LOCATION, tideType: ['HIGH'] },
    });
    const scores = screen.getByTestId('map-callout-scores');
    expect(within(scores).getByTestId('map-callout-fiery').textContent).toBe(`Red Sky ${SCORE_WORDS.MODERATE}`);
    expect(within(scores).getByTestId('map-callout-golden').textContent).toBe(`Golden Hour ${SCORE_WORDS.MODERATE}`);
    expect(within(scores).getByTestId('map-callout-tide').textContent).toBe(`Tide ${TIDE_WORDS.GOOD}`);
    expect(screen.getByTestId('map-callout-tide-fit')).toHaveTextContent(TIDE.fitPhrase);
    // Words only: no score out of 100 survives.
    expect(scores).not.toHaveTextContent(/\b(70|65)\b/);
    // A lift changes no word, so it has no line (R6).
    expect(screen.queryByTestId('map-callout-breakdown')).toBeNull();
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
  });

  it('gives the tide as the reason where it took the word down', async () => {
    await mount({
      rating: 3,
      scoreIndex,
      tideOnLight: {
        ...TIDE, aligned: false, good: false, slotRating: 3,
      },
      location: { ...LOCATION, tideType: ['HIGH'] },
    });
    expect(screen.getByTestId('map-callout-breakdown').textContent).toBe('Maybe · Worth it sky, tide badly timed');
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
    ['good water, timed or not', { good: true, onTheLight: false }, TIDE_WORDS.GOOD],
    ['water that is not good', { good: false }, TIDE_WORDS.OFF],
    ['no tide verdict', { good: null }, null],
  ])('words the tide from the served verdict alone: %s', async (_, fact, word) => {
    await mount({ scoreIndex, tideOnLight: { ...TIDE, ...fact } });
    expect(screen.queryByTestId('map-callout-tide')?.textContent ?? null).toBe(word && `Tide ${word}`);
    expect(screen.queryByText(TIDE.fitPhrase) != null).toBe(word != null);
  });

  it('prints the word alone where no phrase was served', async () => {
    await mount({ scoreIndex, tideOnLight: { ...TIDE, fitPhrase: null } });
    expect(screen.getByTestId('map-callout-tide').textContent).toBe(`Tide ${TIDE_WORDS.GOOD}`);
    expect(screen.queryByTestId('map-callout-tide-fit')).toBeNull();
  });

  it.each([
    ['neither score', { fierySkyPotential: null, goldenHourPotential: null }, []],
    ['only Golden Hour', { fierySkyPotential: null }, [`Golden Hour ${SCORE_WORDS.MODERATE}`]],
  ])('prints nothing for a score that was not served: %s', async (_, row, printed) => {
    await mount({ scoreIndex: buildScoreIndex([scoreRow(row)]) });
    const words = [...document.querySelectorAll('.wf-place-word')].map((el) => el.textContent);
    expect(words).toEqual(printed);
    expect(screen.queryByTestId('map-callout-scores') != null).toBe(printed.length > 0);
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

describe('a written why the sky words make necessary', () => {
  const strong = scoreRow({ rating: 2, fierySkyPotential: 20, goldenHourPotential: 80 });
  const summary = () => screen.queryAllByTestId('map-callout-reason');
  const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('moves up under the verdict and is printed once', async () => {
    await mount({ rating: 2, scoreIndex: buildScoreIndex([strong]) });
    expect(summary()).toHaveLength(1);
    expect(follows(summary()[0], screen.getByTestId('map-callout-topics'))).toBe(true);
    expect(follows(screen.getByTestId('map-callout-verdict'), summary()[0])).toBe(true);
  });

  it.each([
    ['Worth it with Weak and Moderate', 4, 52, 60],
    ['Worth it with Moderate and Weak', 4, 60, 40],
    ['Worth it with both Weak', 5, 20, 30],
    ['Poor with a Strong word', 2, 20, 80],
  ])('is read before the sky words: %s', async (_, rating, fierySkyPotential, goldenHourPotential) => {
    const row = scoreRow({ rating, fierySkyPotential, goldenHourPotential });
    await mount({ rating, scoreIndex: buildScoreIndex([row]) });
    expect(summary()).toHaveLength(1);
    expect(follows(summary()[0], screen.getByTestId('map-callout-scores'))).toBe(true);
  });

  it('stays after the sky words where Worth it has two Moderates', async () => {
    const row = scoreRow({ rating: 4, fierySkyPotential: 60, goldenHourPotential: 60 });
    await mount({ rating: 4, scoreIndex: buildScoreIndex([row]) });
    expect(follows(screen.getByTestId('map-callout-scores'), summary()[0])).toBe(true);
  });

  it.each([
    ['the words agree', { rating: 4 }, strong],
    ['the reader is Lite', { rating: 2, userRole: 'LITE_USER' }, strong],
  ])('stays in its usual place when %s', async (_, props, row) => {
    await mount({ ...props, scoreIndex: buildScoreIndex([row]) });
    expect(summary()).toHaveLength(1);
    expect(follows(screen.getByTestId('map-callout-topics'), summary()[0])).toBe(true);
  });

  it('never lifts the region\'s gloss, which says nothing about this place', async () => {
    const regionGlossIndex = buildRegionGlossIndex([{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ regionName: LOCATION.regionName, glossHeadline: 'Clear', glossDetail: 'A settled coastal evening.' }],
      }],
    }]);
    await mount({
      rating: 2, scoreIndex: buildScoreIndex([{ ...strong, summary: null }]), regionGlossIndex,
    });
    expect(summary()[0]).toHaveTextContent('A settled coastal evening.');
    expect(follows(screen.getByTestId('map-callout-topics'), summary()[0])).toBe(true);
  });
});

describe('one tide statement on the card', () => {
  const coast = {
    ...LOCATION,
    tideType: ['HIGH'],
    forecastsByDate: new Map([[TODAY, { sunset: { id: 41 } }]]),
  };

  it.each([
    ['the tide line carries the phrase: no rising-tide badge', TIDE, false],
    ['the water is Off, with its phrase: no rising-tide badge', { ...TIDE, good: false }, false],
    ['the tide is unknown: the badge stays', { ...TIDE, good: null }, true],
    ['no phrase was served: the badge stays', { ...TIDE, fitPhrase: null }, true],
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
    expect(said()).toBe('Tue sunrise, Poor');
    await act(async () => { view.rerender(card({ ...arrived, rating: 3, ratingKnown: true })); });
    expect(said()).toBe('Tue sunrise, Poor');
  });

  it('says nothing for a window the reader has already stepped away from', async () => {
    const view = await mount(loading);
    fireEvent.click(next());
    await act(async () => { view.rerender(card({ ...loading, event: LATER, rating: 5, ratingKnown: true })); });
    expect(said()).toBe('Tue sunrise, loading');
  });
});

describe('the unrated words', () => {
  const unrated = (displayVerdict, over = {}) => ({
    rating: null,
    ratingFor: () => null,
    scoreIndex: buildScoreIndex([scoreRow({ rating: null, displayVerdict, ...over })]),
  });

  it('says "Not rated in this window" in the headline only, once the ratings are in', async () => {
    await mount(unrated('UNRATED'));
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Not rated in this window$/);
    expect(current()).toHaveTextContent('Not rated');
    expect(current()).not.toHaveTextContent('in this window');
  });

  it.each([
    ['ruled out by the weather', unrated('STAND_DOWN', { triageReason: 'HIGH_CLOUD' }), 'Poor'],
    ['still loading', { ...unrated('UNRATED'), ratingKnown: false }, 'Loading…'],
  ])('keeps its own words when %s', async (_, props, words) => {
    await mount(props);
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(words);
    expect(screen.getByTestId('map-callout-score')).not.toHaveTextContent('in this window');
  });

  it('draws a ruled-out place as it draws a rated Poor: the pill in the headline and the Poor mark in the row', async () => {
    await mount(unrated('STAND_DOWN', { triageReason: 'HIGH_CLOUD' }));

    const pill = screen.getByTestId('map-callout-score').querySelector('.wf-callout-verdict-score');
    expect(pill).toHaveTextContent(/^Poor$/);
    expect(pill).not.toHaveClass('unscored');
    expect(pill).toHaveAttribute('data-mark', 'poor');
    expect(current().querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'poor');
    expect(current().querySelector('.wf-pw-value')).not.toHaveClass('quiet');
    expect(current()).toHaveAccessibleName(/, Poor\b/);
  });

  it('keeps "Not rated" plain: no pill and no mark', async () => {
    await mount(unrated('UNRATED'));

    expect(screen.getByTestId('map-callout-score')).toHaveClass('unscored');
    expect(current().querySelector('.wf-rmark')).toBeNull();
    expect(current().querySelector('.wf-pw-value')).toHaveClass('quiet');
  });

  it('shows no Pro door to a role it does not know', async () => {
    await mount({ userRole: null, rating: 5 });
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
    await mount({ userRole: 'SOMETHING_NEW', rating: 5 });
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
    expect(screen.queryByTestId('map-callout-scores')).toBeNull();
  });
});
