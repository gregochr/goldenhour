/**
 * "How it's changed" on the place card, in both parents (forecast-moved-plan §4): who asks and how often, the first view's
 * line, the block in every state, and the disagreement with the pill. Every place here is invented.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn(() => Promise.resolve({ enabled: false, warnings: [] })) }));
vi.mock('../api/outcomeRatingApi.js', () => ({
  fetchMyRatings: vi.fn(), putRating: vi.fn(), fetchAllRatingsForSlot: vi.fn(),
}));
vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/forecastHistoryApi.js', () => ({ fetchForecastHistory: vi.fn() }));

import { declared } from './cssRuleKit.js';
import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import MapCallout from '../components/map/MapCallout.jsx';
import { fetchForecastHistory } from '../api/forecastHistoryApi.js';
import { fetchLocationNote } from '../api/locationNotesApi';
import { setRewind } from '../utils/rewind.js';
import {
  LOCATION, OTHER, SUNSET_EVENT, TODAY, makeMap,
} from './placePanelKit.jsx';

/** 10:00 BST on the kit's day. */
const NOW = new Date(`${TODAY}T09:00:00Z`);
const AT = `${TODAY}T01:00:00Z`;
const rated = (at, stars) => ({ at, state: 'RATED', stars, tooChangeable: false });
const MOVED = {
  points: [rated('2026-06-12T12:00:00Z', 4), rated(AT, 3)],
  move: { from: 4, to: 3, at: AT, acrossGap: false },
  reason: 'more low cloud expected on the horizon',
};
const SLOTS = { byId: new Map([[`7|${TODAY}|SUNSET`, { confidence: 'MEDIUM' }]]), byName: new Map() };
const PAST = {
  ...SUNSET_EVENT, id: 'solar:2026-06-14:SUNSET', date: '2026-06-14', past: true, label: 'Yesterday sunset',
};

const props = (over) => ({
  location: LOCATION, event: SUNSET_EVENT, rating: 3, ratingKnown: true, scoresKnown: true, userRole: 'PRO_USER',
  slotIndex: SLOTS, ...over,
});
const panel = (over = {}) => <MapPlacePanel {...props(over)} />;
const callout = (over = {}) => <MapCallout {...props(over)} />;

async function mount(element) {
  let result;
  await act(async () => { result = render(element); });
  return result;
}
const press = async (testId) => { await act(async () => { fireEvent.click(screen.getByTestId(testId)); }); };
const block = () => screen.queryByTestId('map-callout-moved');
const line = () => screen.queryByTestId('map-callout-moved-line');
const when = () => screen.getByTestId('map-callout-when');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  currentMap = makeMap();
  fetchForecastHistory.mockReset();
  fetchForecastHistory.mockResolvedValue(MOVED);
  fetchLocationNote.mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
  setRewind(null);
  currentMap = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('who asks', () => {
  it.each(['ADMIN', 'PRO_USER'])('%s asks once for the place and window and sees the block', async (userRole) => {
    await mount(panel({ userRole }));
    expect(fetchForecastHistory.mock.calls).toEqual([[7, TODAY, 'SUNSET']]);
    expect(screen.getByRole('region', { name: 'How it\'s changed' })).toBe(block());
  });

  it.each(['LITE_USER', null])('%s asks nothing and sees no block and no line', async (userRole) => {
    for (const element of [panel({ userRole }), callout({ userRole })]) {
      const view = await mount(element);
      if (screen.queryByTestId('map-sheet-more')) await press('map-sheet-more');
      expect(block()).toBeNull();
      expect(line()).toBeNull();
      view.unmount();
    }
    expect(fetchForecastHistory).not.toHaveBeenCalled();
  });

  it.each([
    ['a travel day', { travelDay: true }],
    ['a wildlife hide', { location: { ...LOCATION, locationType: ['WILDLIFE'] } }],
    ['a wood', { location: { ...LOCATION, locationType: ['LANDSCAPE', 'WOODLAND'] } }],
    ['an enclosed wood', { location: { ...LOCATION, locationType: ['WOODLAND'] } }],
    ['High water', { event: { ...SUNSET_EVENT, kind: 'hw', eventType: 'HIGH_WATER' }, rating: null }],
    ['an astro night', { event: { ...SUNSET_EVENT, kind: 'astro', eventType: 'ASTRO' } }],
  ])('asks nothing on %s', async (_name, over) => {
    await mount(panel(over));
    expect(fetchForecastHistory).not.toHaveBeenCalled();
    expect(block()).toBeNull();
  });

  it('asks for the history of an open hillside, which is a landscape like any other', async () => {
    await mount(panel({ location: { ...LOCATION, locationType: ['LANDSCAPE'] } }));
    expect(fetchForecastHistory).toHaveBeenCalledWith(7, TODAY, 'SUNSET');
  });

  it('asks nothing under a rewind', async () => {
    setRewind(`${TODAY}T08:00:00Z`);
    await mount(panel());
    expect(fetchForecastHistory).not.toHaveBeenCalled();
  });

  it('keeps what it has across window steps, and asks again for a new place', async () => {
    const view = await mount(panel());
    const sunrise = { ...SUNSET_EVENT, eventType: 'SUNRISE', id: `solar:${TODAY}:SUNRISE` };
    await act(async () => { view.rerender(panel({ event: sunrise })); });
    await act(async () => { view.rerender(panel()); });
    expect(fetchForecastHistory.mock.calls).toEqual([[7, TODAY, 'SUNSET'], [7, TODAY, 'SUNRISE']]);
    await act(async () => { view.rerender(panel({ location: OTHER })); });
    await act(async () => { view.rerender(panel()); });
    expect(fetchForecastHistory).toHaveBeenCalledTimes(4);
  });

  it('asks once on the phone, for the first view and the full one', async () => {
    await mount(callout());
    expect(line()).not.toBeNull();
    await press('map-sheet-more');
    expect(screen.getByTestId('map-sheet-rest')).toContainElement(block());
    await press('map-sheet-more');
    await press('map-sheet-more');
    expect(fetchForecastHistory).toHaveBeenCalledTimes(1);
  });
});

describe('the first view', () => {
  it('gives the window\'s name up to "slipped slightly since last night", keeping the confidence', async () => {
    await mount(panel());
    expect(line()).toHaveTextContent('slipped slightly since last night · medium confidence');
    // The window's name stays for a screen reader, read before the new words.
    expect(line().querySelector('.sr-only').textContent).toBe('sunset Mon 21:10, ');
  });

  it('keeps the name\'s own words, unseen, to size the line, so the verdict never grows', async () => {
    await mount(panel());
    const ghost = when().querySelector('.wf-place-when-ghost');
    expect(ghost).toHaveAttribute('aria-hidden', 'true');
    expect(ghost).toHaveTextContent('sunset Mon 21:10 · medium confidence');
    expect(declared('.wf-place-when-ghost', 'visibility')).toBe('hidden');
    expect(declared('.wf-place-when-moved', 'position')).toBe('absolute');
    expect(declared('.wf-place-when-moved', 'overflow')).toBe('hidden');
    expect(declared('.wf-place-when-conf', 'white-space')).toBe('nowrap');
    expect(declared('.wf-place-when--moved', 'flex')).toBe('1 1 auto');
  });

  it('prints the window\'s name before the answer arrives and when the forecast is steady', async () => {
    let answer;
    fetchForecastHistory.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await mount(panel());
    expect(when()).toHaveTextContent('sunset Mon 21:10 · medium confidence');
    expect(line()).toBeNull();
    await act(async () => { answer({ points: [rated('2026-06-12T12:00:00Z', 3), rated(AT, 3)], move: null, reason: null }); });
    expect(line()).toBeNull();
    expect(when()).toHaveTextContent('sunset Mon 21:10 · medium confidence');
  });

  it('is silent when the read fails', async () => {
    fetchForecastHistory.mockRejectedValue(new Error('boom'));
    await mount(callout());
    expect(line()).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('where the new words would be cut', () => {
  const rect = (bottom, right) => ({ top: bottom - 10, bottom, left: 0, right });
  /** The box is 100 wide and one 10px line tall; the words and the confidence sit where a case puts them. */
  const lay = (words, confidence) => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(10, 100));
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function rects() {
      return this.classList.contains('wf-place-when-conf') ? [confidence] : words;
    });
  };
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['wrap below the box', [rect(10, 80), rect(20, 40)], rect(30, 60)],
    ['run past its edge', [rect(10, 120)], rect(30, 60)],
    ['leave the confidence cut at the edge', [rect(10, 80)], rect(10, 120)],
  ])('keeps the window\'s name when the words %s', async (_name, words, confidence) => {
    lay(words, confidence);
    await mount(panel());
    expect(line()).toHaveClass('wf-place-when-moved--out');
    const name = when().firstElementChild;
    expect(name).not.toHaveAttribute('aria-hidden');
    expect(name).not.toHaveClass('wf-place-when-ghost');
    expect(name).toHaveTextContent('sunset Mon 21:10 · medium confidence');
  });

  it('draws the new words when they fit and the confidence drops whole', async () => {
    lay([rect(10, 80)], rect(20, 60));
    await mount(panel());
    expect(line()).not.toHaveClass('wf-place-when-moved--out');
    expect(declared('.wf-place-when-moved--out', 'visibility')).toBe('hidden');
  });
});

describe('the full view', () => {
  it('has the sentence, the graph with its name, and the reason', async () => {
    await mount(panel());
    expect(screen.getByRole('heading', { name: 'How it\'s changed' })).toBeInTheDocument();
    expect(screen.getByTestId('map-callout-moved-sentence').textContent)
      .toBe('Maybe, slipped slightly since last night.');
    expect(screen.getByRole('img', { name: /^Rating at each forecast: 4★ on Fri at 13:00, 3★ last night at 02:00\.$/ }))
      .toBeInTheDocument();
    expect(screen.getByTestId('map-callout-moved-why').textContent)
      .toBe('What changed: more low cloud expected on the horizon.');
    expect(screen.getByText('now')).toBeInTheDocument();
    expect(screen.queryByTestId('moved-key')).toBeNull();
  });

  it('comes after the scores and the written why', async () => {
    const scoreIndex = {
      byId: new Map([[`7|${TODAY}|SUNSET`, { summary: 'A clear slot.', fierySky: 50, goldenHour: 40 }]]), byName: new Map(),
    };
    await mount(panel({ scoreIndex }));
    const reason = screen.getByTestId('map-callout-reason');
    const moved = block();
    const scores = screen.getByTestId('map-callout-scores');
    expect(reason.compareDocumentPosition(moved) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(scores.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keys only the gap marks on the graph, and draws one mark for each', async () => {
    fetchForecastHistory.mockResolvedValue({
      points: [rated('2026-06-11T12:00:00Z', 4), { at: '2026-06-12T12:00:00Z', state: 'NOT_RATED', stars: null, tooChangeable: true },
        { at: '2026-06-13T12:00:00Z', state: 'STOOD_DOWN', stars: null, tooChangeable: false }, rated(AT, 3)],
      move: { from: 4, to: 3, at: AT, acrossGap: true },
      reason: null,
    });
    await mount(panel());
    expect(screen.getByTestId('moved-key').textContent).toBe('○ not rated– ruled out by the weather');
    expect(screen.getAllByTestId('moved-point').map((p) => p.getAttribute('data-state')))
      .toEqual(['rated', 'not-rated', 'stood-down', 'rated']);
    // Ruled out is not a gap: the last two points (Poor, then Maybe) compare.
    expect(line()).toHaveTextContent(/slightly since/);
  });

  it('draws no graph for one forecast', async () => {
    fetchForecastHistory.mockResolvedValue({ points: [rated(AT, 3)], move: null, reason: null });
    await mount(panel());
    expect(screen.getByTestId('map-callout-moved-sentence'))
      .toHaveTextContent('First forecast for this sunset, made at 02:00 today. Nothing to compare yet.');
    expect(screen.queryByRole('img', { name: /Rating at each forecast/ })).toBeNull();
  });

  it('draws nothing at all for no points', async () => {
    fetchForecastHistory.mockResolvedValue({ points: [], move: null, reason: null });
    await mount(panel());
    expect(block()).toBeNull();
    expect(screen.queryByTestId('map-callout-moved-slot')).toBeNull();
  });

  it('shows one quiet line while loading', async () => {
    let answer;
    fetchForecastHistory.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await mount(panel());
    expect(screen.getByTestId('map-callout-moved-loading').textContent).toBe('Loading how it\'s changed…');
    await act(async () => { answer(MOVED); });
    expect(screen.queryByTestId('map-callout-moved-loading')).toBeNull();
  });

  it('says so when the answer has no points at all', async () => {
    fetchForecastHistory.mockResolvedValue({});
    await mount(panel());
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn\'t load how it\'s changed');
  });

  it('on a past window ends with the reader\'s rating, a dotted line and a diamond, and no "now"', async () => {
    const location = {
      ...LOCATION,
      forecastsByDate: new Map([['2026-06-14', { sunset: { solarEventTime: '2026-06-14T20:30:00' } }]]),
    };
    const ratings = {
      loaded: true, covers: () => true, mine: new Map([['7|2026-06-14|SUNSET', { rating: 4 }]]),
      saving: new Set(), saveError: new Set(), rate: vi.fn(), clearSaveError: vi.fn(),
    };
    await mount(panel({ location, event: PAST, ratings }));
    expect(screen.getByTestId('map-callout-moved-sentence').textContent)
      .toBe('The final forecast was 3★, previously 4★. You gave it 4★.');
    expect(screen.getByTestId('moved-mine')).toBeInTheDocument();
    expect(screen.queryByText('now')).toBeNull();
    expect(screen.getByRole('img', { name: /You gave it 4★\.$/ })).toBeInTheDocument();
    expect(line()).toBeNull();
  });

  it('on a past window with no stored event time still says no "now", and draws no event line', async () => {
    await mount(panel({ event: PAST }));
    expect(screen.getByRole('img', { name: /^Rating at each forecast: / })).toBeInTheDocument();
    expect(screen.queryByText('now')).toBeNull();
    expect(screen.queryByTestId('moved-mine')).toBeNull();
    expect(document.querySelector('.wf-moved-event')).toBeNull();
  });
});

describe('when the pill and the last point disagree', () => {
  it('reads once more, then draws it when it agrees', async () => {
    fetchForecastHistory.mockResolvedValueOnce({ points: [rated(AT, 4)], move: null, reason: null });
    await mount(panel());
    expect(fetchForecastHistory).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('map-callout-moved-sentence')).toHaveTextContent('Maybe, slipped slightly');
  });

  it('draws nothing, and stops asking, when it still disagrees', async () => {
    fetchForecastHistory.mockResolvedValue({ points: [rated(AT, 4)], move: null, reason: null });
    await mount(panel());
    expect(fetchForecastHistory).toHaveBeenCalledTimes(2);
    expect(block()).toBeNull();
    expect(line()).toBeNull();
    expect(screen.queryByTestId('map-callout-moved-loading')).toBeNull();
  });

  it('reads once more when the pill then moves on', async () => {
    const view = await mount(panel({ rating: 3 }));
    expect(fetchForecastHistory).toHaveBeenCalledTimes(1);
    await act(async () => { view.rerender(panel({ rating: 5 })); });
    expect(fetchForecastHistory).toHaveBeenCalledTimes(2);
    expect(block()).toBeNull();
    await act(async () => { view.rerender(panel({ rating: 3 })); });
    expect(block()).not.toBeNull();
  });

  it.each([
    ['agrees', 5, true],
    ['still disagrees', 4, false],
  ])('reads for a pill that changed while a read was in flight, once, when the answer %s', async (_name, stars, drawn) => {
    let answer;
    const held = () => new Promise((resolve) => { answer = resolve; });
    const ending = (n) => ({ points: [rated(AT, n)], move: null, reason: null });
    fetchForecastHistory.mockResolvedValueOnce(ending(4)).mockImplementationOnce(held).mockResolvedValue(ending(stars));
    const view = await mount(panel({ rating: 3 }));
    expect(fetchForecastHistory).toHaveBeenCalledTimes(2);

    await act(async () => { view.rerender(panel({ rating: 5 })); });
    expect(fetchForecastHistory).toHaveBeenCalledTimes(2);
    await act(async () => { answer(ending(4)); });
    await act(async () => {});

    expect(fetchForecastHistory).toHaveBeenCalledTimes(3);
    expect(block() !== null).toBe(drawn);
  });

  it('waits, without reading again, while the pill\'s own answer is not in', async () => {
    await mount(panel({ rating: null, ratingKnown: false }));
    expect(fetchForecastHistory).toHaveBeenCalledTimes(1);
    expect(block()).toBeNull();
    expect(line()).toBeNull();
  });
});

describe('Try again', () => {
  beforeEach(() => { vi.spyOn(document, 'hasFocus').mockReturnValue(true); });
  afterEach(() => { vi.restoreAllMocks(); });

  const slot = () => screen.getByTestId('map-callout-moved-slot');

  async function failThenRetry(element) {
    fetchForecastHistory.mockRejectedValueOnce(new Error('boom'));
    await mount(element);
    if (screen.queryByTestId('map-sheet-more')) await press('map-sheet-more');
    let answer;
    let refuse;
    fetchForecastHistory.mockReturnValueOnce(new Promise((resolve, reject) => { answer = resolve; refuse = reject; }));
    screen.getByTestId('map-callout-moved-retry').focus();
    await press('map-callout-moved-retry');
    return { answer, refuse };
  }

  it.each([['the panel', panel], ['the phone sheet', callout]])(
    'in %s keeps focus in the block while loading and after it loads, announcing both',
    async (_name, card) => {
      const { answer } = await failThenRetry(card());
      expect(screen.getByTestId('map-callout-moved-loading')).toBeInTheDocument();
      expect(document.activeElement).toBe(slot());
      expect(slot().querySelector('[role="status"]')).toHaveTextContent('Loading how it’s changed…');
      await act(async () => { answer(MOVED); });
      expect(block()).toBeInTheDocument();
      expect(document.activeElement).toBe(slot());
      expect(slot().querySelector('[role="status"]')).toHaveTextContent('How it’s changed loaded');
    },
  );

  it('keeps focus when it fails again', async () => {
    const { refuse } = await failThenRetry(panel());
    await act(async () => { refuse(new Error('again')); });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(document.activeElement).toBe(slot());
  });

  it('keeps the slot, saying nothing more, when the retry finds no history', async () => {
    const { answer } = await failThenRetry(panel());
    await act(async () => { answer({ points: [], move: null, reason: null }); });
    expect(block()).toBeNull();
    expect(document.activeElement).toBe(slot());
  });

  it('is never moved by a first load', async () => {
    await mount(panel());
    expect(slot()).not.toHaveAttribute('tabindex');
    expect(document.activeElement).toBe(document.body);
  });
});

describe('why a place reads Not rated: the too changeable sentence', () => {
  const SENTENCE = 'The weather is too changeable to call this far ahead. We\'ll look again nearer the time.';
  const skipped = { points: [], move: null, reason: null, tooChangeable: true };
  const why = () => screen.queryByTestId('map-callout-changeable-why');
  const unrated = {
    rating: null,
    slotIndex: { byId: new Map([[`7|${TODAY}|SUNSET`, { confidence: 'MEDIUM', displayVerdict: 'UNRATED' }]]), byName: new Map() },
  };

  it('says so under "Not rated" for a place never rated, whose history is empty', async () => {
    fetchForecastHistory.mockResolvedValue(skipped);
    await mount(panel(unrated));
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Not rated/);
    expect(why()).toHaveTextContent(SENTENCE);
  });

  it('says so for a place rated and then withdrawn', async () => {
    fetchForecastHistory.mockResolvedValue({
      ...skipped, points: [rated('2026-06-12T12:00:00Z', 4), { at: AT, state: 'NOT_RATED', stars: null }],
    });
    await mount(panel(unrated));
    expect(why()).toHaveTextContent(SENTENCE);
  });

  it('says nothing when the server does not flag it, as for a place sent and still waiting', async () => {
    fetchForecastHistory.mockResolvedValue({ ...skipped, tooChangeable: false });
    await mount(panel(unrated));
    expect(why()).toBeNull();
  });

  it.each([
    ['a rated place', { rating: 3 }],
    ['a past window', { event: PAST, rating: null }],
    ['a Lite reader', { rating: null, userRole: 'LITE_USER' }],
    ['a wildlife hide', { rating: null, location: { ...LOCATION, locationType: ['WILDLIFE'] } }],
  ])('says nothing on %s', async (_name, over) => {
    fetchForecastHistory.mockResolvedValue(skipped);
    await mount(panel({ ...unrated, ...over }));
    expect(why()).toBeNull();
  });

  it('says nothing after a failed read', async () => {
    fetchForecastHistory.mockRejectedValue(new Error('no'));
    await mount(panel(unrated));
    expect(why()).toBeNull();
  });
});
