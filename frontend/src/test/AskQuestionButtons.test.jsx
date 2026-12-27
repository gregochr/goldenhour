import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import AskQuestionButtons from '../components/ask/AskQuestionButtons.jsx';

/**
 * The question buttons on their own (ask-question-buttons-plan.md B1 to B8): the four hooks they read are
 * mutable values here, so a press can be made with the exact `askTyped` arguments read back, and a phase can
 * change between a render and a press.
 */

let mockAsk;
let mockContext;
let mockHome;
let mockFavourites;
vi.mock('../context/AskContext.jsx', () => ({ useAsk: () => mockAsk }));
vi.mock('../hooks/useAskRequestContext.js', () => ({ default: () => mockContext }));
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  useWindowFirstBriefing: () => ({ homePlace: mockHome }),
}));
vi.mock('../context/FavouritesContext.jsx', () => ({ useFavourites: () => mockFavourites }));

/** 10:00 in the UK on Monday 5 October 2026. */
const NOW = new Date('2026-10-05T09:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mockAsk = {
    phase: 'empty', question: '', typedDisabled: false, removedWindow: null, askTyped: vi.fn(),
  };
  mockContext = {
    regionIds: [], windowId: '2026-10-06_sunrise', windowLabel: 'Tomorrow sunrise', placeName: 'Low Hauxley',
  };
  mockHome = 'Newcastle';
  mockFavourites = { status: 'ready', locationIds: new Set([4]) };
});

afterEach(() => { vi.useRealTimers(); });

const keepFocus = vi.fn();
const tree = (over = {}) => (
  <AskQuestionButtons view="plan" viewLabel="This week · all regions" keepFocus={keepFocus} {...over} />
);
const group = () => screen.queryByTestId('ask-question-buttons');
const names = () => screen.queryAllByRole('button').map((b) => b.textContent.replace('⌂', ''));

describe('what is drawn', () => {
  it('names the three buttons, in a group named by its heading and the cost', () => {
    render(tree());

    expect(screen.getByRole('group', { name: /^Ask about tomorrow's sunrise.*uses 1 question$/ })).toBe(group());
    expect(names()).toEqual([
      'Worth going out in the next few days?', 'Best near home?', 'Best of my places?', 'How is Low Hauxley?',
    ]);
    for (const name of names()) {
      // The mark is decorative, so the accessible name is the words alone.
      expect(screen.getByRole('button', { name })).toHaveClass('wf-btn', 'wf-btn--secondary');
    }
    expect(screen.getByTestId('ask-question-button-places').querySelector('[data-testid="bookmark-mark"]'))
      .not.toBeNull();
  });

  it.each([
    ['answer', /^Ask next about tomorrow's sunrise/],
    ['cant', /^Ask next about tomorrow's sunrise/],
    ['empty', /^Ask about tomorrow's sunrise/],
  ])('heads the %s phase', (phase, name) => {
    mockAsk.phase = phase;
    render(tree());
    expect(screen.getByRole('group', { name })).toBeInTheDocument();
  });

  it.each(['busy', 'plan', 'error'])('is absent in the %s phase', (phase) => {
    mockAsk.phase = phase;
    render(tree());
    expect(group()).toBeNull();
  });

  it('is absent while typed questions are off', () => {
    mockAsk.typedDisabled = true;
    render(tree());
    expect(group()).toBeNull();
  });

  it.each(['2026-10-05_astro', '2026-10-05_aurora', 'nonsense'])('is absent for the window %s', (windowId) => {
    mockContext.windowId = windowId;
    render(tree());
    expect(group()).toBeNull();
  });

  it('is absent after a reply when nothing is on offer', () => {
    mockAsk.phase = 'answer';
    mockHome = null;
    mockFavourites = { status: 'off', locationIds: new Set() };
    mockContext.placeName = null;
    render(tree());
    expect(group()).toBeNull();
  });

  it('adds ", all regions" only while the map\'s scope is narrower', () => {
    mockContext.regionIds = [3];
    const view = render(tree({ view: 'map' }));
    expect(screen.getByRole('group', { name: /^Ask about tomorrow's sunrise, all regions/ })).toBeInTheDocument();

    mockContext.regionIds = [];
    view.rerender(tree({ view: 'map' }));
    expect(screen.getByRole('group')).not.toHaveAccessibleName(/all regions/);
  });

  it('asks about the next few days once the reader has removed the window chip', () => {
    mockAsk.removedWindow = '2026-10-06_sunrise';
    render(tree());
    expect(screen.getByRole('group', { name: /^Ask about the next few days/ })).toBeInTheDocument();
  });

  it('does not offer the place its own question back', () => {
    mockAsk.phase = 'answer';
    mockAsk.question = "How is Low Hauxley for tomorrow's sunrise?";
    render(tree());
    expect(names()).toEqual(['Best near home?', 'Best of my places?']);
  });
});

describe('a press', () => {
  it.each([
    ['home', "Where is best near home for tomorrow's sunrise?"],
    ['places', "Which of my places is best for tomorrow's sunrise?"],
    ['place', "How is Low Hauxley for tomorrow's sunrise?"],
  ])('%s sends its sentence for the window, to every region', (kind, sentence) => {
    mockContext.regionIds = [3];
    render(tree({ view: 'map', viewLabel: 'Map · My area' }));

    fireEvent.click(screen.getByTestId(`ask-question-button-${kind}`));

    expect(mockAsk.askTyped).toHaveBeenCalledTimes(1);
    expect(mockAsk.askTyped).toHaveBeenCalledWith(sentence, {
      regionIds: [],
      windowId: '2026-10-06_sunrise',
      windowLabel: 'Tomorrow sunrise',
      view: 'map',
      viewLabel: 'Map · all regions',
    });
  });

  it('keeps the screen\'s own label on the screen, and sends no window once removed', () => {
    mockAsk.removedWindow = '2026-10-06_sunrise';
    render(tree());

    fireEvent.click(screen.getByTestId('ask-question-button-home'));

    expect(mockAsk.askTyped).toHaveBeenCalledWith('Where is best near home over the next few days?', {
      regionIds: [],
      windowId: null,
      windowLabel: null,
      view: 'plan',
      viewLabel: 'This week · all regions',
    });
  });

  it('moves focus first, then asks', () => {
    const order = [];
    mockAsk.askTyped = vi.fn(() => { order.push('ask'); });
    render(tree({ keepFocus: () => order.push('focus') }));

    fireEvent.click(screen.getByTestId('ask-question-button-home'));

    expect(order).toEqual(['focus', 'ask']);
  });

  // The press handler's own guard, reached by changing the mocked value behind a drawn button. The app cannot do this:
  // there a change redraws first. A real double press is in `AskConversationQuestionButtons.test.jsx`.
  it.each([
    ['typed questions have been turned off', () => { mockAsk.typedDisabled = true; }],
    ['a question is already out', () => { mockAsk.phase = 'busy'; }],
  ])('the handler itself sends nothing when the ask value it reads says %s', (_name, change) => {
    render(tree());
    const button = screen.getByTestId('ask-question-button-home');
    change();

    fireEvent.click(button);

    expect(mockAsk.askTyped).not.toHaveBeenCalled();
    expect(keepFocus).not.toHaveBeenCalled();
  });
});

describe('UK midnight', () => {
  const press = () => fireEvent.click(screen.getByTestId('ask-question-button-home'));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  });

  it.each([
    ['in GMT', '2026-12-07T23:59:00Z', '2026-12-08'],
    ['under BST', '2026-10-05T22:59:00Z', '2026-10-06'],
  ])('%s, redraws "tomorrow\'s" as "this morning\'s" and sends what it then says', (_name, before, day) => {
    vi.setSystemTime(new Date(before));
    mockContext.windowId = `${day}_sunrise`;
    render(tree());
    expect(screen.getByRole('group')).toHaveAccessibleName(/tomorrow's sunrise/);

    act(() => { vi.advanceTimersByTime(61_000); });

    expect(screen.getByRole('group')).toHaveAccessibleName(/this morning's sunrise/);
    press();
    expect(mockAsk.askTyped.mock.calls[0][0]).toBe("Where is best near home for this morning's sunrise?");
  });

  it('a press after midnight but before the redraw sends nothing and redraws', () => {
    vi.setSystemTime(new Date('2026-12-07T23:59:00Z'));
    mockContext.windowId = '2026-12-08_sunrise';
    render(tree());
    vi.setSystemTime(new Date('2026-12-08T00:00:05Z'));

    press();

    expect(mockAsk.askTyped).not.toHaveBeenCalled();
    expect(screen.getByRole('group')).toHaveAccessibleName(/this morning's sunrise/);
  });
});

describe('a travel day', () => {
  it('draws no buttons for an away window', () => {
    mockContext.windowAway = true;
    render(tree({ view: 'map' }));

    expect(group()).toBeNull();
  });
});

describe('a button that goes without a press', () => {
  beforeEach(() => { keepFocus.mockClear(); });

  it('parks focus when the focused button\'s offer lapses', () => {
    const view = render(tree());
    screen.getByTestId('ask-question-button-home').focus();
    mockHome = null;

    view.rerender(tree());

    expect(keepFocus).toHaveBeenCalledTimes(1);
  });

  it('parks focus when the whole group goes', () => {
    const view = render(tree());
    screen.getByTestId('ask-question-button-places').focus();
    mockAsk.typedDisabled = true;

    view.rerender(tree());

    expect(group()).toBeNull();
    expect(keepFocus).toHaveBeenCalledTimes(1);
  });

  it('leaves focus alone when it was not on a button', () => {
    const view = render(tree());
    mockAsk.typedDisabled = true;

    view.rerender(tree());

    expect(keepFocus).not.toHaveBeenCalled();
  });
});
