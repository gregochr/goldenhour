/**
 * The press counter's client half (ask-follow-ups-plan.md §4): a Ready answer that opens is counted once, never
 * awaited, never under a Rewind, and a failed count changes nothing the reader sees.
 */

import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act } from '@testing-library/react';
import {
  auth, ctx, finishOpening, installAskConversationMocks, openReadyById, removeAskConversationMocks, renderAsk,
} from './askConversationHarness.jsx';
import { readyResponse } from './askFixtures.js';
import { markReadyOpened } from '../api/askApi.js';
import { setRewind } from '../utils/rewind.js';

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
  markReadyOpened: vi.fn(),
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: auth.role }) }));

beforeEach(() => {
  installAskConversationMocks();
  markReadyOpened.mockResolvedValue(undefined);
});

afterEach(() => {
  removeAskConversationMocks();
  setRewind(null);
});

describe('counting a Ready answer that opens', () => {
  it('counts it once, by its id, when the answer is on screen and not before', async () => {
    await renderAsk();
    await openReadyById('BEST_NEXT');
    expect(markReadyOpened).not.toHaveBeenCalled();

    await finishOpening();

    expect(ctx.current.phase).toBe('answer');
    expect(markReadyOpened).toHaveBeenCalledTimes(1);
    expect(markReadyOpened).toHaveBeenCalledWith('BEST_NEXT');
  });

  it('counts two presses before the answer opens as one open, the one that opened', async () => {
    await renderAsk();
    await openReadyById('BEST_NEXT');
    await openReadyById('AM_OR_PM');

    await finishOpening();

    expect(markReadyOpened).toHaveBeenCalledTimes(1);
    expect(markReadyOpened).toHaveBeenCalledWith('AM_OR_PM');
  });

  it('does not count an answer cleared before it opened', async () => {
    await renderAsk();
    await openReadyById('BEST_NEXT');
    act(() => ctx.current.clear());

    await finishOpening();

    expect(markReadyOpened).not.toHaveBeenCalled();
  });

  it('does not count a question whose answer cannot open', async () => {
    await renderAsk();
    act(() => ctx.current.openReady({ ...readyResponse().questions[0], answer: null }));

    await finishOpening();

    expect(markReadyOpened).not.toHaveBeenCalled();
  });

  it('sends nothing under a Rewind, and the answer still opens', async () => {
    await renderAsk();
    setRewind('2026-10-04T09:00:00Z');
    await openReadyById('BEST_NEXT');

    await finishOpening();

    expect(ctx.current.phase).toBe('answer');
    expect(markReadyOpened).not.toHaveBeenCalled();
  });

  it('keeps the answer on screen when the count fails', async () => {
    markReadyOpened.mockRejectedValue(new Error('offline'));
    await renderAsk();
    await openReadyById('BEST_NEXT');

    await finishOpening();

    expect(markReadyOpened).toHaveBeenCalledTimes(1);
    expect(ctx.current.phase).toBe('answer');
    expect(ctx.current.question).toBe(readyResponse().questions.find((q) => q.id === 'BEST_NEXT').text);
  });

  it('shows the answer without waiting for a count that never returns', async () => {
    markReadyOpened.mockReturnValue(new Promise(() => {}));
    await renderAsk();
    await openReadyById('BEST_NEXT');

    await finishOpening();

    expect(ctx.current.phase).toBe('answer');
    expect(ctx.current.answer).not.toBeNull();
  });
});
