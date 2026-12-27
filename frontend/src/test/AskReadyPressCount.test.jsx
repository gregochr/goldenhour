/**
 * The press counter's client half (ask-follow-ups-plan.md §4): a Ready answer that opens is counted once, never
 * awaited, never under a Rewind, and a failed count changes nothing the reader sees.
 */

import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useAskSend, { READY_OPEN_MS } from '../hooks/useAskSend.js';
import { markReadyOpened } from '../api/askApi.js';
import { setRewind } from '../utils/rewind.js';
import { ACTION } from '../utils/askConversation.js';
import { readyResponse } from './askFixtures.js';

vi.mock('../api/askApi.js', () => ({ ask: vi.fn(), markReadyOpened: vi.fn() }));

const question = (id) => readyResponse().questions.find((q) => q.id === id);
const dispatch = vi.fn();
const actions = () => dispatch.mock.calls.map(([action]) => action.type);

function mount() {
  const { result } = renderHook(() => useAskSend({
    dispatch, thread: [], isPro: true, refetchAllowance: vi.fn(), applyServed: vi.fn(),
  }));
  return result;
}

const open = (hook, value) => act(() => hook.current.openReady(value));
const finishOpening = () => act(() => vi.advanceTimersByTime(READY_OPEN_MS));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  markReadyOpened.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  setRewind(null);
});

describe('counting a Ready answer that opens', () => {
  it('counts it once, by its id, when the answer is on screen and not before', () => {
    const hook = mount();
    open(hook, question('BEST_NEXT'));
    expect(markReadyOpened).not.toHaveBeenCalled();

    finishOpening();

    expect(actions()).toEqual([ACTION.READY_OPENED, ACTION.ANSWERED]);
    expect(markReadyOpened).toHaveBeenCalledTimes(1);
    expect(markReadyOpened).toHaveBeenCalledWith('BEST_NEXT');
  });

  it('counts two presses before the answer opens as one open, the one that opened', () => {
    const hook = mount();
    open(hook, question('BEST_NEXT'));
    open(hook, question('AM_OR_PM'));

    finishOpening();

    expect(markReadyOpened).toHaveBeenCalledTimes(1);
    expect(markReadyOpened).toHaveBeenCalledWith('AM_OR_PM');
  });

  it('does not count an answer cleared before it opened', () => {
    const hook = mount();
    open(hook, question('BEST_NEXT'));
    act(() => hook.current.clear());

    finishOpening();

    expect(markReadyOpened).not.toHaveBeenCalled();
  });

  it('does not count a question whose answer cannot open', () => {
    const hook = mount();
    open(hook, { ...question('BEST_NEXT'), answer: null });

    finishOpening();

    expect(markReadyOpened).not.toHaveBeenCalled();
    expect(actions()).toEqual([]);
  });

  it('sends nothing under a Rewind, and the answer still opens', () => {
    setRewind('2026-10-04T09:00:00Z');
    const hook = mount();
    open(hook, question('BEST_NEXT'));

    finishOpening();

    expect(actions()).toContain(ACTION.ANSWERED);
    expect(markReadyOpened).not.toHaveBeenCalled();
  });

  it('drops a failed count: the answer is on screen and nothing else is dispatched', async () => {
    markReadyOpened.mockRejectedValue(new Error('offline'));
    const hook = mount();
    open(hook, question('BEST_NEXT'));

    finishOpening();
    await act(async () => {});

    expect(markReadyOpened).toHaveBeenCalledTimes(1);
    expect(actions()).toEqual([ACTION.READY_OPENED, ACTION.ANSWERED]);
  });

  it('shows the answer without waiting for a count that never returns', () => {
    markReadyOpened.mockReturnValue(new Promise(() => {}));
    const hook = mount();
    open(hook, question('BEST_NEXT'));

    finishOpening();

    expect(actions()).toContain(ACTION.ANSWERED);
  });
});
