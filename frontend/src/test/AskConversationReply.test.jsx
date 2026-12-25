import React, { useLayoutEffect } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, render, screen, waitFor, within,
} from '@testing-library/react';
import { AskProvider, useAsk } from '../context/AskContext.jsx';
import AskConversation from '../components/ask/AskConversation.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { AskApiError } from '../api/askApi.js';
import {
  briefing, cantResponse, NOW, ownResponse, readyResponse, settings,
} from './askFixtures.js';

vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));
import { ask, getAskSettings, getReady } from '../api/askApi.js';

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));

/**
 * The parts of the conversation around the reply: what a "not in the forecast" reply carries, and that no
 * question bubble is drawn before anything has been asked.
 */

let conv;
function Capture() {
  const value = useAsk();
  // A layout effect: it runs in the commit itself, so once the DOM shows a value this copy holds it too.
  useLayoutEffect(() => { conv = value; });
  return null;
}

async function renderConversation() {
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockImplementation(() => ({
    briefing: briefing(), reachById: new Map(), effectiveReachById: new Map(), scoreRows: [], isPro: true,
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

const askTyped = (text) => act(async () => { await conv.askTyped(text, { view: 'plan' }); });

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

describe('a "not in the forecast" reply', () => {
  it('says the forecast moved when the server ended the thread, as an answer does', async () => {
    await renderConversation();
    ask.mockResolvedValueOnce(ownResponse());
    await askTyped('Where is good?');
    ask.mockResolvedValueOnce(cantResponse({ threadReset: true }));

    await askTyped('Where can I park?');

    expect(within(screen.getByTestId('ask-live')).getByTestId('ask-thread-reset'))
      .toHaveTextContent('The forecast has updated since your last question');
  });

  it('offers a suggested question even when this view does not list it', async () => {
    await renderConversation();
    // Only the map lists this one; the server picks "try" by scope, not by view.
    expect(screen.queryByTestId('ask-ready-COASTAL_HIGH')).toBeNull();
    ask.mockResolvedValueOnce(cantResponse({ try: [{ id: 'COASTAL_HIGH', text: 'Best coastal spot at high tide?' }] }));

    await askTyped('Where can I park?');

    expect(within(screen.getByTestId('ask-try')).getByTestId('ask-ready-COASTAL_HIGH')).toBeInTheDocument();
  });
});

describe('the question bubble', () => {
  it('is not drawn before anything is asked, nor after a first question is refused', async () => {
    await renderConversation();
    expect(screen.queryByTestId('ask-question')).toBeNull();
    ask.mockRejectedValueOnce(new AskApiError({ status: 429, code: 'RATE_LIMITED', error: null }));

    await askTyped('Where is good?');

    expect(screen.getByTestId('ask-input-error')).toBeInTheDocument();
    expect(screen.queryByTestId('ask-question')).toBeNull();
  });
});
