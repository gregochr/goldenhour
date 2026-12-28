/**
 * The seams of `AskProvider`'s requests: exactly one request per question, what a stale reply may still do,
 * what a Ready tap refuses, the guards on picks, and which callbacks keep their identity.
 */

import React, { createRef, StrictMode, useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  auth, ctx, Capture, refusal, installAskConversationMocks, removeAskConversationMocks,
} from './askConversationHarness.jsx';
import { WindowFirstBriefingProvider } from '../context/WindowFirstBriefingContext.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { AskProvider, READY_OPEN_MS } from '../context/AskContext.jsx';
import AskConversation from '../components/ask/AskConversation.jsx';
import AskInputRow from '../components/ask/AskInputRow.jsx';
import {
  astroRow, cantResponse, deferred, nightPick, ownResponse, readyResponse, SALTBURN, settings,
} from './askFixtures.js';
import { getAstroConditions } from '../api/astroApi.js';

vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: vi.fn() }));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn() }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({ getReach: vi.fn(), getSettings: vi.fn() }));
vi.mock('../api/regionApi.js', () => ({ fetchRegions: vi.fn(), fetchRegionDriveTimes: vi.fn() }));
vi.mock('../api/astroApi.js', () => ({ getAstroConditions: vi.fn() }));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: auth.role }) }));
import { ask, getAskSettings } from '../api/askApi.js';

beforeEach(installAskConversationMocks);
afterEach(removeAskConversationMocks);

const inputRef = createRef();

/** A surface that can be closed and reopened while its provider stays mounted. */
function Surface() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen((v) => !v)}>toggle surface</button>
      {open && (
        <>
          <AskConversation view="plan" viewLabel="This week · all regions" />
          <AskInputRow inputRef={inputRef} view="plan" viewLabel="This week · all regions" />
        </>
      )}
    </>
  );
}

const app = () => (
  <WindowFirstBriefingProvider>
    <AskProvider>
      <Capture />
      <Surface />
    </AskProvider>
  </WindowFirstBriefingProvider>
);

async function mountApp({ wrapper } = {}) {
  const view = render(app(), wrapper ? { wrapper } : undefined);
  await waitFor(() => expect(ctx.current?.availability).toBe('on'));
  return view;
}

/** Signs the reader in as another role, as an in-session role refresh would. */
async function becomes(view, role) {
  auth.role = role;
  await act(async () => { view.rerender(app()); });
}

const field = () => screen.getByTestId('ask-input');
const type = (text) => fireEvent.change(field(), { target: { value: text } });
const toggle = () => fireEvent.click(screen.getByRole('button', { name: 'toggle surface' }));
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const readyById = (id) => readyResponse().questions.find((q) => q.id === id);

/** Leaves every request out until the test settles it. */
function holdRequests() {
  const pending = [];
  ask.mockImplementation(() => {
    const d = deferred();
    pending.push(d);
    return d.promise;
  });
  return pending;
}

const start = (question) => act(async () => { void ctx.current.askTyped(question, { view: 'plan' }); });

describe('one question, one request', () => {
  it('a double press on the send button asks once', async () => {
    holdRequests();
    await mountApp();
    type('Where is good?');

    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).dblClick(screen.getByTestId('ask-send'));

    expect(ask).toHaveBeenCalledTimes(1);
  });

  // The presses above each re-render before the next, so the disabled button stops them. Two inside one batch are
  // what a very fast double press is, and each question costs money.
  it('two sends of one question before React redraws ask once, the second saying so', async () => {
    holdRequests();
    await mountApp();
    let second;

    await act(async () => {
      void ctx.current.askTyped('Where is good?', { view: 'plan' });
      second = ctx.current.askTyped('Where is good?', { view: 'plan' });
    });

    expect(ask).toHaveBeenCalledTimes(1);
    await expect(second).resolves.toBe('duplicate');
  });

  it('two retries before React redraws re-ask once', async () => {
    const pending = holdRequests();
    await mountApp();
    await start('Where is good?');
    await act(async () => { pending[0].reject(refusal(502, 'ENGINE_FAILED')); });

    await act(async () => {
      void ctx.current.retry();
      void ctx.current.retry();
    });

    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('the same question can be asked again once Clear has dropped the one out', async () => {
    holdRequests();
    await mountApp();
    await start('Where is good?');
    act(() => ctx.current.clear());

    await start('Where is good?');

    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('Enter followed by a click on the button asks once', async () => {
    holdRequests();
    await mountApp();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.type(field(), 'Where is good?{Enter}');
    await user.click(screen.getByTestId('ask-send'));

    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('a double press on "Try again" re-asks once', async () => {
    const pending = holdRequests();
    await mountApp();
    type('Where is good?');
    fireEvent.click(screen.getByTestId('ask-send'));
    await act(async () => { pending[0].reject(refusal(502, 'ENGINE_FAILED')); });

    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).dblClick(screen.getByTestId('ask-retry'));

    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('closing the surface and opening it again while a question is out asks nothing more, and the answer lands', async () => {
    const pending = holdRequests();
    await mountApp();
    type('Where is good?');
    fireEvent.click(screen.getByTestId('ask-send'));
    toggle();
    toggle();
    type('Another?');
    fireEvent.click(screen.getByTestId('ask-send'));
    await act(async () => { pending[0].resolve(ownResponse()); });

    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('ask-summary')).toHaveTextContent('Saltburn is your best bet');
  });

  it('under StrictMode one question is one request', async () => {
    holdRequests();
    await mountApp({ wrapper: StrictMode });
    type('Where is good?');
    fireEvent.click(screen.getByTestId('ask-send'));
    await flush();

    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe('what a stale reply still does', () => {
  it('a late FAILURE re-reads the allowance once and resolves "superseded"', async () => {
    const pending = holdRequests();
    await mountApp();
    let first;
    await act(async () => { first = ctx.current.askTyped('first?', { view: 'plan' }); });
    await start('second?');
    const before = getAskSettings.mock.calls.length;

    await act(async () => { pending[0].reject(refusal(502, 'ENGINE_FAILED')); });
    await flush();

    await expect(first).resolves.toBe('superseded');
    expect(getAskSettings).toHaveBeenCalledTimes(before + 1);
  });

  it('a late "Ask is off" after Clear does not switch Ask off', async () => {
    const pending = holdRequests();
    await mountApp();
    await start('first?');
    act(() => ctx.current.clear());

    await act(async () => { pending[0].reject(refusal(404, null)); });
    await flush();

    expect(ctx.current.availability).toBe('on');
  });

  it('after the reader stops being PRO, a late answer neither lands nor applies its figures', async () => {
    const pending = holdRequests();
    const view = await mountApp();
    await start('first?');
    await becomes(view, 'LITE_USER');
    getAskSettings.mockReturnValue(new Promise(() => {}));

    await act(async () => { pending[0].resolve(ownResponse({ allowanceLeft: 0, allowanceLimit: 3 })); });

    expect(ctx.current.phase).toBe('empty');
    expect(ctx.current.thread).toHaveLength(0);
    expect(ctx.current.allowance.left).toBe(3);
  });

  it('clears on losing PRO even for a reader who only became PRO after the provider mounted', async () => {
    ask.mockResolvedValue(ownResponse());
    auth.role = 'LITE_USER';
    const view = render(app());
    await waitFor(() => expect(ctx.current?.availability).toBe('locked'));
    await becomes(view, 'PRO_USER');
    await waitFor(() => expect(ctx.current.availability).toBe('on'));
    await start('first?');
    await flush();
    expect(ctx.current.phase).toBe('answer');

    await becomes(view, 'LITE_USER');

    expect(ctx.current.phase).toBe('empty');
  });

  it('after a sign-out (no role) a late answer does not land', async () => {
    const pending = holdRequests();
    const view = await mountApp();
    await start('first?');
    await becomes(view, undefined);
    await act(async () => { pending[0].resolve(ownResponse()); });

    expect(ctx.current.phase).toBe('empty');
  });

  it('a typed answer arriving while a Ready answer is still opening is dropped, not shown in its place', async () => {
    const pending = holdRequests();
    await mountApp();
    await start('typed?');
    act(() => ctx.current.openReady(readyById('BEST_NEXT')));
    getAskSettings.mockReturnValue(new Promise(() => {}));

    await act(async () => { pending[0].resolve(ownResponse({ allowanceLeft: 0, allowanceLimit: 3 })); });

    expect(ctx.current.phase).toBe('busy');
    expect(ctx.current.kind).toBe('ready');
    expect(ctx.current.allowance.left).toBe(3);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_OPEN_MS); });
    expect(ctx.current.question).toBe('Best spot tonight?');
    expect(ctx.current.answer.summary).toContain('Whitby is the best of tonight');
  });

  it('a new question cancels a Ready answer still opening even when it is refused', async () => {
    const pending = holdRequests();
    await mountApp();
    act(() => ctx.current.openReady(readyById('BEST_NEXT')));
    await start('typed?');
    await act(async () => { pending[0].reject(refusal(429, 'RATE_LIMITED')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_OPEN_MS * 2); });

    expect(ctx.current.phase).toBe('empty');
    expect(ctx.current.answer).toBeNull();
  });
});

describe('what an answer does to the numbering and the allowance', () => {
  it('numbers every landed answer anew, Ready and typed alike', async () => {
    const pending = holdRequests();
    await mountApp();
    const ids = [];
    act(() => ctx.current.openReady(readyById('BEST_NEXT')));
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_OPEN_MS); });
    ids.push(ctx.current.answer.id);
    await start('one?');
    await act(async () => { pending[0].resolve(ownResponse()); });
    ids.push(ctx.current.answer.id);
    act(() => ctx.current.openReady(readyById('AM_OR_PM')));
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_OPEN_MS); });
    ids.push(ctx.current.answer.id);
    await start('two?');
    await act(async () => { pending[1].resolve(cantResponse()); });
    ids.push(ctx.current.answer.id);

    expect(ids).toEqual([1, 2, 3, 4]);
  });

  it.each([
    ['only the count left', { allowanceLimit: undefined }],
    ['only the limit', { allowanceLeft: undefined }],
  ])('an answer carrying %s re-reads the allowance', async (_name, over) => {
    ask.mockResolvedValue(ownResponse(over));
    await mountApp();
    const before = getAskSettings.mock.calls.length;

    await start('one?');
    await flush();

    expect(getAskSettings).toHaveBeenCalledTimes(before + 1);
  });

  it('a body that is not an answer is a failure, re-read once', async () => {
    ask.mockResolvedValue({ nonsense: true });
    await mountApp();
    const before = getAskSettings.mock.calls.length;
    let outcome;

    await act(async () => { outcome = await ctx.current.askTyped('one?', { view: 'plan' }); });
    await flush();

    expect(outcome).toBe('failed');
    expect(ctx.current.phase).toBe('error');
    expect(getAskSettings).toHaveBeenCalledTimes(before + 1);
  });

  it('an ordinary failure re-reads the allowance once', async () => {
    ask.mockRejectedValue(refusal(500, null));
    await mountApp();
    const before = getAskSettings.mock.calls.length;

    await start('one?');
    await flush();

    expect(getAskSettings).toHaveBeenCalledTimes(before + 1);
  });
});

describe('clear() leaves no timer behind', () => {
  it('cancels the one a Ready tap armed', async () => {
    // A bare provider (no briefing) holds no timer of its own but the Ready answer's.
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue({
      briefing: null, reachById: new Map(), isPro: true, todayStr: '2026-10-05', tomorrowStr: '2026-10-06',
    });
    getAskSettings.mockReturnValue(new Promise(() => {}));
    render(<AskProvider><Capture /></AskProvider>);
    await waitFor(() => expect(ctx.current).toBeDefined());
    act(() => ctx.current.openReady(readyById('BEST_NEXT')));
    expect(vi.getTimerCount()).toBe(1);

    act(() => ctx.current.clear());

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the order of the reads one answer sets off', () => {
  it('reads the allowance before the night the answer names', async () => {
    const pending = holdRequests();
    getAstroConditions.mockResolvedValue([astroRow()]);
    await mountApp();
    await start('Dark sky tonight?');
    const reads = [];
    getAskSettings.mockImplementation(async () => { reads.push('allowance'); return settings(); });
    getAstroConditions.mockImplementation(async () => { reads.push('night'); return [astroRow()]; });

    await act(async () => {
      pending[0].resolve(ownResponse({ picks: [nightPick()], events: [], allowanceLeft: undefined }));
    });
    await flush();

    expect(reads).toEqual(['allowance', 'night']);
  });
});

describe('a Ready tap that must do nothing', () => {
  it('a LITE reader’s openReady changes nothing', async () => {
    auth.role = 'LITE_USER';
    render(app());
    await waitFor(() => expect(ctx.current?.availability).toBe('locked'));

    act(() => ctx.current.openReady(readyById('BEST_NEXT')));

    expect(ctx.current.phase).toBe('empty');
  });

  it('a Ready question with no answer leaves the question already out alone', async () => {
    const pending = holdRequests();
    await mountApp();
    await start('first?');

    act(() => ctx.current.openReady({ id: 'X', text: 'No answer', answer: null }));
    expect(ctx.current.question).toBe('first?');
    await act(async () => { pending[0].resolve(ownResponse()); });

    expect(ctx.current.phase).toBe('answer');
    expect(ctx.current.answer.id).toBe(1);
  });

  it('a question with no text opens with an empty one, not "undefined"', async () => {
    await mountApp();
    const ready = readyById('BEST_NEXT');
    delete ready.text;

    act(() => ctx.current.openReady(ready));

    expect(ctx.current.question).toBe('');
    expect(ctx.current.asked).toEqual({
      view: null, viewLabel: null, regionIds: [], windowId: null, windowLabel: null,
    });
  });
});

describe('the window chip', () => {
  const CONTEXT = {
    view: 'map', viewLabel: 'Map', regionIds: [3], windowId: '2026-10-10_sunrise', windowLabel: 'Saturday sunrise',
  };

  it('stays out until restored, then is sent again', async () => {
    ask.mockResolvedValue(ownResponse());
    await mountApp();
    act(() => ctx.current.removeContextWindow(CONTEXT.windowId));
    await act(async () => { await ctx.current.askTyped('one?', CONTEXT); });
    expect(ask.mock.calls[0][0]).not.toHaveProperty('windowId');
    expect(ctx.current.asked.windowLabel).toBeNull();

    act(() => ctx.current.restoreContextWindow());
    await act(async () => { await ctx.current.askTyped('two?', CONTEXT); });

    expect(ask.mock.calls[1][0].windowId).toBe(CONTEXT.windowId);
    expect(ctx.current.asked.windowLabel).toBe('Saturday sunrise');
  });

  it('a removal with no id is "nothing removed"', async () => {
    await mountApp();
    act(() => ctx.current.removeContextWindow(undefined));

    expect(ctx.current.removedWindow).toBeNull();
  });

  it('a question of blanks is ignored', async () => {
    await mountApp();
    let outcome;

    await act(async () => { outcome = await ctx.current.askTyped('   ', { view: 'plan' }); });

    expect(outcome).toBe('ignored');
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('retry only from the error state', () => {
  it('does nothing while an answer is on screen', async () => {
    ask.mockResolvedValue(ownResponse());
    await mountApp();
    await start('one?');

    await act(async () => { await ctx.current.retry(); });

    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('does nothing once the reader stops being PRO', async () => {
    ask.mockRejectedValue(refusal(500, null));
    const view = await mountApp();
    await start('one?');
    const stale = ctx.current.retry;
    await becomes(view, 'LITE_USER');

    await act(async () => { await ctx.current.retry(); });

    expect(ask).toHaveBeenCalledTimes(1);
    expect(stale).not.toBe(ctx.current.retry);
  });
});

describe('the callbacks keep their identity', () => {
  const NAMES = ['askTyped', 'openReady', 'selectPick', 'openPlan', 'backToAnswer', 'registerMapContext',
    'clear', 'retry', 'removeContextWindow', 'restoreContextWindow'];
  const snapshot = () => ({ cards: ctx.current.pickCards, ...Object.fromEntries(NAMES.map((n) => [n, ctx.current[n]])) });
  const changedSince = (before) => Object.keys(before).filter((key) => before[key] !== snapshot()[key]).sort();

  it('keeps all of them, and the cards, across a render that changes none of their inputs', async () => {
    ask.mockResolvedValue(ownResponse());
    await mountApp();
    await start('one?');
    const before = snapshot();

    act(() => ctx.current.registerMapContext({ regionIds: [], viewLabel: 'Map' }));

    expect(changedSince(before)).toEqual([]);
  });

  it('a landed answer changes only what reads the thread, the conversation and the cards', async () => {
    const pending = holdRequests();
    await mountApp();
    const before = snapshot();
    await start('one?');
    await act(async () => { pending[0].resolve(ownResponse()); });

    expect(changedSince(before)).toEqual(['askTyped', 'cards', 'openPlan', 'retry', 'selectPick']);
  });

  it('a selection keeps the cards and every callback', async () => {
    ask.mockResolvedValue(ownResponse());
    await mountApp();
    await start('one?');
    const before = snapshot();

    act(() => ctx.current.selectPick(1));

    expect(changedSince(before)).toEqual([]);
    expect(ctx.current.pickCards.map((card) => card.locationId)[0]).toBe(SALTBURN);
  });
});

describe('a pick that has no card', () => {
  it('openPlan and selectPick ignore it', async () => {
    ask.mockResolvedValue(ownResponse());
    await mountApp();
    await start('one?');

    act(() => ctx.current.openPlan(9));
    act(() => ctx.current.selectPick(9));

    expect(ctx.current.phase).toBe('answer');
    expect(ctx.current.selectionNonce).toBe(0);
  });
});

describe('typed questions and the served figures', () => {
  it('are off when the server says typed questions are unavailable', async () => {
    getAskSettings.mockResolvedValue(settings({ typedAvailable: false }));
    render(app());

    await waitFor(() => expect(ctx.current?.availability).toBe('on'));

    expect(ctx.current.typedDisabled).toBe(true);
  });
});

describe('words typed and not sent', () => {
  it('do not outlive the role that typed them', async () => {
    auth.role = 'PRO_USER';
    const view = await mountApp();
    type('half a question');
    expect(ctx.current.draft.read()).toBe('half a question');
    toggle();

    await becomes(view, 'LITE_USER');

    expect(ctx.current.draft.read()).toBe('');
  });

  it('keeps the words typed and not sent through "New conversation"', async () => {
    auth.role = 'PRO_USER';
    await mountApp();
    type('half a question');
    act(() => { ctx.current.clear(); });
    expect(ctx.current.draft.read()).toBe('half a question');
  });
});
