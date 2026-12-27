import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import AskConversation from '../components/ask/AskConversation.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { AskApiError } from '../api/askApi.js';
import {
  briefing, cantResponse, deferred, NOW, ownResponse, readyResponse, settings,
} from './askFixtures.js';

vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));
import { ask, getAskSettings, getReady } from '../api/askApi.js';

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));

import { AskProvider } from '../context/AskContext.jsx';
import { CaptureAsk as Capture, latestAsk as conv } from './askProbe.jsx';

/**
 * The question buttons inside the real conversation: where they sit among its live regions, what a press puts
 * on the wire, where focus goes, and that a refusal brings them back with the answer
 * (ask-question-buttons-plan.md B1, B6).
 */

const HOME = 'Where is best near home over the next few days?';

async function renderConversation() {
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockImplementation(() => ({
    briefing: briefing(),
    reachById: new Map(),
    effectiveReachById: new Map(),
    scoreRows: [],
    isPro: true,
    homePlace: 'Newcastle',
  }));
  render(
    <AskProvider>
      <Capture />
      <AskConversation view="plan" viewLabel="This week · all regions" />
    </AskProvider>,
  );
  await waitFor(() => expect(conv.availability).toBe('on'));
  await screen.findByTestId('ask-ready-BEST_NEXT');
}

const buttons = () => screen.queryByTestId('ask-question-buttons');
const home = () => screen.getByRole('button', { name: 'Best near home?' });
const askTyped = (text) => act(async () => { await conv.askTyped(text, { view: 'plan' }); });
/** Whether `a` comes before `b` in the document. */
const before = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.resetAllMocks();
  localStorage.clear();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('where the question buttons sit', () => {
  it('above the Ready questions while nothing is asked', async () => {
    await renderConversation();

    expect(before(buttons(), screen.getByTestId('ask-ready-list'))).toBe(true);
    expect(screen.getByRole('group', { name: /^Ask about the next few days/ })).toBe(buttons());
  });

  it('under a fresh answer, outside the live region that announces it', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse());

    await askTyped('Where is good?');

    const live = screen.getByTestId('ask-live');
    expect(within(live).queryByTestId('ask-question-buttons')).toBeNull();
    expect(before(live, buttons())).toBe(true);
    // An answer with picks has a subject, so these are its follow-ups (ask-follow-ups-plan.md A6).
    expect(screen.getByRole('group', { name: /^Ask next.*uses 1 question$/ })).toBe(buttons());
  });

  it('under a "not in the forecast" reply', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(cantResponse());

    await askTyped('Where can I park?');

    expect(within(screen.getByTestId('ask-live')).queryByTestId('ask-question-buttons')).toBeNull();
    expect(before(screen.getByTestId('ask-live'), buttons())).toBe(true);
  });

  it('is absent while a question is out, and a refusal puts the answer and the buttons back', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse());
    await askTyped('Where is good?');
    const out = deferred();
    ask.mockReturnValueOnce(out.promise);

    await act(async () => { void conv.askTyped('And later?', { view: 'plan' }); });
    expect(buttons()).toBeNull();

    await act(async () => { out.reject(new AskApiError({ status: 429, code: 'RATE_LIMITED', error: 'Slow down.' })); });

    const restored = screen.getByTestId('ask-restored');
    expect(within(restored).queryByTestId('ask-question-buttons')).toBeNull();
    expect(before(restored, buttons())).toBe(true);
    expect(before(screen.getByTestId('ask-live'), buttons())).toBe(true);
  });
});

describe('a press, on the real conversation', () => {
  it('sends the sentence as a typed question to every region, and parks focus on the conversation', async () => {
    await renderConversation();
    const out = deferred();
    ask.mockReturnValueOnce(out.promise);
    home().focus();

    await act(async () => { fireEvent.click(home()); });

    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toMatchObject({ question: HOME, regionIds: [] });
    expect(screen.getByTestId('ask-conversation')).toHaveFocus();
    expect(screen.getByTestId('ask-question')).toHaveTextContent(HOME);
    expect(buttons()).toBeNull();
    await act(async () => { out.resolve(ownResponse()); });
    expect(buttons()).not.toBeNull();
    expect(screen.getByTestId('ask-chip-view')).toHaveTextContent('This week · all regions');
  });

  it('a double press sends exactly one question', async () => {
    await renderConversation();
    const out = deferred();
    ask.mockReturnValueOnce(out.promise);
    const button = home();

    fireEvent.click(button);
    fireEvent.click(button);
    await act(async () => {});

    expect(ask).toHaveBeenCalledTimes(1);
    await act(async () => { out.resolve(ownResponse()); });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('parks focus on the conversation when the group goes under a focused button without a press', async () => {
    await renderConversation();
    const out = deferred();
    ask.mockReturnValueOnce(out.promise);
    home().focus();

    await act(async () => { void conv.askTyped('Where is good?', { view: 'plan' }); });

    expect(buttons()).toBeNull();
    expect(screen.getByTestId('ask-conversation')).toHaveFocus();
    await act(async () => { out.resolve(ownResponse()); });
  });
});

/**
 * The picks a follow-up button carries (ask-follow-ups-plan.md A2): kept with the question on the client, for
 * "Try again" and for the follow-ups under its answer, and never sent.
 */
describe('the picks a follow-up carries, on the real conversation', () => {
  const why = () => screen.queryByRole('button', { name: 'Why Saltburn?' });
  const CARRIED = [
    { locationId: 124, windowId: '2026-10-05_sunset' },
    { locationId: 123, windowId: '2026-10-05_sunset' },
  ];
  const press = () => act(async () => { fireEvent.click(why()); });

  it('are never sent, survive "Try again", and keep the subject under an answer with no pick', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse({ events: [] }));
    await askTyped('Where is good?');

    ask.mockRejectedValueOnce(new AskApiError({ status: 500, code: null, error: null }));
    await press();

    expect(conv.phase).toBe('error');
    expect(conv.asked.offeredFrom).toEqual(CARRIED);

    ask.mockResolvedValueOnce(ownResponse({ picks: [], events: [] }));
    await act(async () => { await conv.retry(); });

    expect(conv.asked.offeredFrom).toEqual(CARRIED);
    // Its own question is not offered again; the subject is still Saltburn.
    expect(why()).toBeNull();
    expect(screen.getByRole('group', { name: /^Ask next about Saltburn, this evening's sunset/ })).toBe(buttons());
    expect(screen.getByRole('button', { name: 'Saltburn or Whitby?' })).toBeInTheDocument();

    ask.mockResolvedValueOnce(ownResponse({ picks: [], events: [] }));
    await askTyped('How is Roseberry?');

    for (const [body] of ask.mock.calls) {
      expect(body).not.toHaveProperty('offeredFrom');
      expect(JSON.stringify(body)).not.toContain('offeredFrom');
    }
    const { thread } = ask.mock.calls.at(-1)[0];
    expect(thread.map((x) => x.picks.length)).toEqual([2, 0]);
    // A typed question's answer with no pick has no follow-ups: the opening row stands.
    expect(screen.getByRole('group', { name: /^Ask next about the next few days/ })).toBe(buttons());
  });

  it('are kept when the follow-up is answered "not in the forecast"', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse({ events: [] }));
    await askTyped('Where is good?');
    ask.mockResolvedValueOnce(cantResponse());

    await press();

    expect(conv.phase).toBe('cant');
    expect(screen.getByRole('button', { name: 'Saltburn or Whitby?' })).toBeInTheDocument();
  });
});

describe('what the session keeps, on the real conversation', () => {
  const why = () => screen.queryByRole('button', { name: 'Why Saltburn?' });
  const press = (name) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

  it('sends a follow-up with its window though that window\'s chip was removed', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse({ events: [] }));
    await askTyped('Where is good?');
    await act(async () => { conv.removeContextWindow('2026-10-05_sunset'); });
    ask.mockResolvedValueOnce(ownResponse({ picks: [], events: [] }));

    await press('Why Saltburn?');

    expect(ask.mock.calls.at(-1)[0]).toMatchObject({ windowId: '2026-10-05_sunset' });
  });

  it('does not offer a question again that was "not in the forecast", until a new conversation', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse({ events: [] }));
    await askTyped('Where is good?');
    ask.mockResolvedValueOnce(cantResponse());
    await press('Why Saltburn?');
    const sent = ask.mock.calls.at(-1)[0].question;
    ask.mockResolvedValueOnce(ownResponse({ events: [] }));
    await askTyped('And later?');

    expect(conv.askedQuestions).toEqual(['Where is good?', sent, 'And later?']);
    expect(why()).toBeNull();
    for (const [body] of ask.mock.calls) expect(body).not.toHaveProperty('askedQuestions');

    await act(async () => { conv.clear(); });
    expect(conv.askedQuestions).toEqual([]);
  });

  it('starts the list again when the server ends the thread', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse({ events: [] }));
    await askTyped('Where is good?');
    ask.mockResolvedValueOnce(ownResponse({ events: [], threadReset: true, threadResetReason: 'forecast updated' }));

    await askTyped('And now?');

    expect(conv.askedQuestions).toEqual(['And now?']);
  });

  it('keeps the list through a failure and a refusal, and leaves a refused question off it', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse({ events: [] }));
    await askTyped('Where is good?');
    ask.mockRejectedValueOnce(new AskApiError({ status: 500, code: null, error: null }));
    await askTyped('Broken?');
    expect(conv.askedQuestions).toEqual(['Where is good?']);

    ask.mockRejectedValueOnce(new AskApiError({ status: 429, code: 'RATE_LIMITED', error: 'Slow down.' }));
    await askTyped('Too fast?');

    expect(conv.askedQuestions).toEqual(['Where is good?']);
  });
});
