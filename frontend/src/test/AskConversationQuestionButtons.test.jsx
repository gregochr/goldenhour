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
