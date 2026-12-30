import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import AskQuestionButtons from '../components/ask/AskQuestionButtons.jsx';
import { setRewind } from '../utils/rewind.js';

/**
 * The follow-ups in the drawn group (ask-follow-ups-plan.md part A and B): which buttons stand in which phase, the
 * exact arguments a press sends, and what happens when the words or the offer have gone stale. The hooks the
 * component reads are mutable values here; the offers themselves are covered in `askFollowUps.test.js`.
 */

let mockAsk;
let mockContext;
let mockBriefing;
vi.mock('../context/AskContext.jsx', () => ({ useAsk: () => mockAsk }));
vi.mock('../hooks/useAskRequestContext.js', () => ({ default: () => mockContext }));
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({ useWindowFirstBriefing: () => mockBriefing }));
vi.mock('../context/FavouritesContext.jsx', () => ({
  useFavourites: () => ({ status: 'off', locationIds: new Set() }),
}));

/** 10:00 in the UK on Monday 5 October 2026. */
const NOW = new Date('2026-10-05T09:00:00Z');
const SAT = '2026-10-10';
const SUN = '2026-10-11';

const slot = (locationId, locationName, date) => ({
  locationId, locationName, solarEventTime: `${date}T06:00:00`, claudeRating: 4,
});
const day = (date) => ({
  date,
  eventSummaries: [{
    targetType: 'SUNRISE',
    regions: [{ slots: [slot(1, 'Bamburgh', date), slot(2, 'Low Hauxley', date)] }],
    unregioned: [],
  }],
});
const pick = (rank, locationId) => ({
  rank, locationId, date: SAT, targetType: 'SUNRISE', windowId: `${SAT}_sunrise`,
});
const CARRIED = [{ locationId: 1, windowId: `${SAT}_sunrise` }, { locationId: 2, windowId: `${SAT}_sunrise` }];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mockAsk = {
    phase: 'answer',
    question: 'Where on Saturday?',
    typedDisabled: false,
    removedWindow: null,
    selectedPick: null,
    asked: null,
    askedQuestions: ['Where on Saturday?'],
    answer: { picks: [pick(1, 1), pick(2, 2)] },
    askTyped: vi.fn(),
  };
  mockContext = {
    regionIds: [3], windowId: '2026-10-06_sunrise', windowLabel: 'Tomorrow sunrise', windowAway: false, placeName: null,
  };
  mockBriefing = {
    homePlace: 'Newcastle',
    briefing: { days: [day(SAT), day(SUN)] },
    upcomingEvents: [{ date: SAT, targetType: 'SUNRISE' }, { date: SUN, targetType: 'SUNRISE' }],
    travelDayDates: new Set(),
    reachById: new Map(),
  };
});

afterEach(() => { vi.useRealTimers(); });

const keepFocus = vi.fn();
const tree = (over = {}) => (
  <AskQuestionButtons view="map" viewLabel="Map · My area" keepFocus={keepFocus} {...over} />
);
const group = () => screen.queryByTestId('ask-question-buttons');
const names = () => screen.queryAllByRole('button').map((b) => b.textContent.replace('⌂', ''));
const press = (kind) => fireEvent.click(screen.getByTestId(`ask-question-button-${kind}`));

describe('under an answer with a subject', () => {
  it('draws the follow-ups under the subject and its window, in the table\'s order, with the cost', () => {
    render(tree());

    expect(screen.getByRole('group', { name: /^Ask next about Bamburgh, Saturday's sunrise.*uses 1 question$/ }))
      .toBe(group());
    expect(names()).toEqual(['Why Bamburgh?', 'Bamburgh or Low Hauxley?', 'Sunday instead?']);
    for (const name of names()) {
      expect(screen.getByRole('button', { name })).toHaveClass('wf-btn', 'wf-btn--secondary');
    }
    // The map's scope is narrower, and these name their own places, so no ", all regions".
    expect(group()).not.toHaveTextContent('all regions');
  });

  it('are kept while the map\'s window is a travel day or a night', () => {
    mockContext.windowAway = true;
    mockContext.windowId = '2026-10-06_astro';
    render(tree());
    expect(names()).toHaveLength(3);
  });

  it('follow the highlighted pick', () => {
    mockAsk.selectedPick = 2;
    render(tree());
    expect(names()[0]).toBe('Why Low Hauxley?');
  });

  it('are kept on the picks a follow-up carried when its answer has none', () => {
    mockAsk.answer = { picks: [] };
    mockAsk.asked = { offeredFrom: [{ locationId: 2, windowId: `${SAT}_sunrise` }] };
    render(tree());
    expect(names()[0]).toBe('Why Low Hauxley?');
  });

  it('are kept after a follow-up is answered "not in the forecast"', () => {
    mockAsk.phase = 'cant';
    mockAsk.answer = { picks: [] };
    mockAsk.asked = { offeredFrom: [{ locationId: 1, windowId: `${SAT}_sunrise` }] };
    render(tree());
    expect(names()[0]).toBe('Why Bamburgh?');
  });

  it('give way to the opening row when a typed question\'s answer has no pick', () => {
    mockAsk.answer = { picks: [] };
    render(tree());
    expect(screen.getByRole('group', { name: /^Ask next about tomorrow's sunrise, all regions/ })).toBe(group());
    expect(names()).toEqual(['Best near home?']);
  });

  it('give way to the opening row once every one has been asked, never a dead end', () => {
    mockAsk.askedQuestions = [
      "Why is Bamburgh rated Worth it for Saturday's sunrise?",
      "Which is better for Saturday's sunrise, Bamburgh or Low Hauxley?",
      "Is Bamburgh better for Sunday's sunrise than Saturday's sunrise?",
      "Where is best near home for Saturday's sunrise?",
    ];
    render(tree());
    expect(screen.getByRole('group', { name: /^Ask next about tomorrow's sunrise, all regions/ })).toBe(group());
    expect(names()).toEqual(['Best near home?']);
  });

  it('give way to nothing when the opening row has nothing left either', () => {
    mockBriefing.homePlace = null;
    mockAsk.askedQuestions = [
      "Why is Bamburgh rated Worth it for Saturday's sunrise?",
      "Which is better for Saturday's sunrise, Bamburgh or Low Hauxley?",
      "Is Bamburgh better for Sunday's sunrise than Saturday's sunrise?",
    ];
    render(tree());
    expect(group()).toBeNull();
  });

  it('never offer the question on screen again', () => {
    mockAsk.question = "Why is Bamburgh rated Worth it for Saturday's sunrise?";
    mockAsk.askedQuestions = [];
    render(tree());
    expect(names()).toEqual(['Bamburgh or Low Hauxley?', 'Sunday instead?', 'Best near home on Saturday?']);
  });

  it.each(['busy', 'plan', 'error'])('are absent in the %s phase', (phase) => {
    mockAsk.phase = phase;
    render(tree());
    expect(group()).toBeNull();
  });

  it('are absent while typed questions are off', () => {
    mockAsk.typedDisabled = true;
    render(tree());
    expect(group()).toBeNull();
  });

  it('are not drawn on the opening view, whatever the last answer held', () => {
    mockAsk.phase = 'empty';
    mockAsk.question = '';
    mockAsk.askedQuestions = [];
    render(tree());
    expect(names()).toEqual(['Worth going out?', 'Best near home?']);
  });

  it('are not drawn while rewound: the opening row stands', () => {
    setRewind('2026-10-05T09:00:00Z');
    try {
      render(tree());
      expect(names()).toEqual(['Best near home?']);
    } finally {
      setRewind(null);
    }
  });

  it('go when the subject\'s window passes, without anything else happening', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-10-10T06:29:00Z'));
    mockContext.windowId = null;
    render(tree());
    expect(names()[0]).toBe('Why Bamburgh?');

    act(() => { vi.advanceTimersByTime(61_000); });

    expect(names()).toEqual(['Best near home?']);
  });
});

describe('a follow-up press', () => {
  it.each([
    ['why', "Why is Bamburgh rated Worth it for Saturday's sunrise?"],
    ['compare', "Which is better for Saturday's sunrise, Bamburgh or Low Hauxley?"],
  ])('%s sends its sentence with the pick\'s window, to every region', (kind, sentence) => {
    render(tree());

    press(kind);

    expect(keepFocus).toHaveBeenCalled();
    expect(mockAsk.askTyped).toHaveBeenCalledWith(sentence, {
      regionIds: [],
      windowId: `${SAT}_sunrise`,
      windowLabel: 'Sat 10 sunrise',
      view: 'map',
      viewLabel: 'Map · all regions',
      offeredFrom: CARRIED,
    });
  });

  it('"Sunday instead?" sends no window, as it is about two', () => {
    render(tree({ view: 'plan', viewLabel: 'This week · all regions' }));

    press('day');

    expect(mockAsk.askTyped).toHaveBeenCalledWith(
      "Is Bamburgh better for Sunday's sunrise than Saturday's sunrise?",
      {
        regionIds: [], windowId: null, windowLabel: null, view: 'plan', viewLabel: 'This week · all regions',
        offeredFrom: CARRIED,
      },
    );
  });

  it('after the window has passed, sends nothing and redraws', () => {
    mockContext.windowId = null;
    render(tree());
    vi.setSystemTime(new Date('2026-10-10T07:00:00Z'));

    press('why');

    expect(mockAsk.askTyped).not.toHaveBeenCalled();
    // Saturday's picks are no subject any more, so the opening buttons for the map's window stand instead.
    expect(names()).toEqual(['Best near home?']);
  });

  it('after UK midnight changed the words, sends nothing and redraws with the new ones', () => {
    vi.setSystemTime(new Date('2026-10-09T22:59:00Z'));
    render(tree());
    vi.setSystemTime(new Date('2026-10-09T23:00:05Z'));

    press('why');

    expect(mockAsk.askTyped).not.toHaveBeenCalled();
    press('why');
    expect(mockAsk.askTyped.mock.calls[0][0]).toBe("Why is Bamburgh rated Worth it for this morning's sunrise?");
  });
});

describe('"Worth going out?"', () => {
  beforeEach(() => {
    mockAsk.phase = 'empty';
    mockAsk.question = '';
    mockAsk.askedQuestions = [];
    mockAsk.answer = null;
  });

  it('is first in the opening row and asks about the window the next question carries, in every region', () => {
    render(tree());
    expect(names()).toEqual(['Worth going out?', 'Best near home?']);

    press('worth');

    expect(mockAsk.askTyped).toHaveBeenCalledWith("Is it worth going out for tomorrow's sunrise?", {
      regionIds: [], windowId: '2026-10-06_sunrise', windowLabel: 'Tomorrow sunrise', view: 'map',
      viewLabel: 'Map · all regions',
    });
  });

  it('asks about the next few days once no window is carried', () => {
    mockAsk.removedWindow = '2026-10-06_sunrise';
    render(tree());

    press('worth');

    expect(mockAsk.askTyped).toHaveBeenCalledWith('Is it worth going out in the next few days?', {
      regionIds: [], windowId: null, windowLabel: null, view: 'map', viewLabel: 'Map · all regions',
    });
  });

  it('after UK midnight changed its words, sends nothing and redraws', () => {
    vi.setSystemTime(new Date('2026-10-05T22:59:00Z'));
    render(tree());
    vi.setSystemTime(new Date('2026-10-05T23:00:05Z'));

    press('worth');

    expect(mockAsk.askTyped).not.toHaveBeenCalled();
    press('worth');
    expect(mockAsk.askTyped.mock.calls[0][0]).toBe("Is it worth going out for this morning's sunrise?");
  });

  it('is offered to a reader with no home and no bookmarks', () => {
    mockBriefing.homePlace = null;
    mockContext.regionIds = [];
    mockContext.windowId = null;
    render(tree());
    expect(screen.getByRole('group', { name: /^Ask about the next few days/ })).toBe(group());
    expect(names()).toEqual(['Worth going out?']);
  });

  it.each([
    ['a travel day', { windowAway: true }],
    ['a night', { windowId: '2026-10-06_astro' }],
  ])('is not drawn while the map\'s window is %s', (_name, over) => {
    Object.assign(mockContext, over);
    render(tree());
    expect(group()).toBeNull();
  });

  it('is not offered once asked, and is not on the reply view', () => {
    mockAsk.askedQuestions = ["Is it worth going out for tomorrow's sunrise?"];
    const view = render(tree());
    expect(names()).toEqual(['Best near home?']);

    mockAsk.askedQuestions = [];
    mockAsk.phase = 'cant';
    mockAsk.answer = { picks: [] };
    view.rerender(tree());
    expect(names()).toEqual(['Best near home?']);
  });
});

describe('focus', () => {
  beforeEach(() => { keepFocus.mockClear(); });

  it('is parked when the last follow-up goes from under it', () => {
    mockBriefing.homePlace = null;
    const view = render(tree());
    screen.getByTestId('ask-question-button-why').focus();
    mockAsk.askedQuestions = [
      "Why is Bamburgh rated Worth it for Saturday's sunrise?",
      "Which is better for Saturday's sunrise, Bamburgh or Low Hauxley?",
      "Is Bamburgh better for Sunday's sunrise than Saturday's sunrise?",
      "Where is best near home for Saturday's sunrise?",
    ];

    view.rerender(tree());

    expect(group()).toBeNull();
    expect(keepFocus).toHaveBeenCalledTimes(1);
  });
});
