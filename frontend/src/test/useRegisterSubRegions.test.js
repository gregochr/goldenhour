import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import useRegisterSubRegions from '../hooks/useRegisterSubRegions.js';
import { getSubRegions } from '../api/subRegionApi.js';
import { markInterestsDismissed, markPostcodePromptDismissed } from '../api/settingsApi.js';
import { persistSubRegions } from '../utils/subRegionSave.js';
import { makeState } from './subRegionFixtures.js';

vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({
  markPostcodePromptDismissed: vi.fn(), markInterestsDismissed: vi.fn(),
}));
vi.mock('../utils/subRegionSave.js', () => ({ persistSubRegions: vi.fn() }));

const mount = () => {
  const page = { setStep: vi.fn(), suppressPostcodePrompt: vi.fn() };
  return { page, ...renderHook(() => useRegisterSubRegions(page)) };
};
const arrive = (result) => act(() => result.current.continueAfterHome());

describe('useRegisterSubRegions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSubRegions.mockResolvedValue(makeState({ suggested: [10, 11] }));
    markPostcodePromptDismissed.mockResolvedValue({});
    markInterestsDismissed.mockResolvedValue({});
    persistSubRegions.mockResolvedValue({});
  });

  afterEach(() => { vi.useRealTimers(); });

  it('opens the step on the server’s suggestion', async () => {
    const { result, page } = mount();

    await arrive(result);

    expect(page.setStep).toHaveBeenCalledWith('SUB_REGIONS');
    expect(result.current.selected).toEqual([10, 11]);
    expect(result.current.state.limit).toBeGreaterThan(0);
  });

  it('opens it on the places already held, when there are any', async () => {
    getSubRegions.mockResolvedValue(makeState({ picks: [12], suggested: [10], status: 'FREE_UNTIL' }));
    const { result } = mount();

    await arrive(result);

    expect(result.current.selected).toEqual([12]);
  });

  it('recalculates an untouched choice on a return, and keeps an edited one', async () => {
    const { result } = mount();
    await arrive(result);

    getSubRegions.mockResolvedValue(makeState({ suggested: [13] }));
    await arrive(result);
    expect(result.current.selected).toEqual([13]);

    act(() => result.current.choose([11]));
    getSubRegions.mockResolvedValue(makeState({ suggested: [12] }));
    await arrive(result);

    expect(result.current.selected).toEqual([11]);
  });

  it.each([
    ['has nothing to choose', () => getSubRegions.mockResolvedValue({ enforced: false })],
    ['cannot be read', () => getSubRegions.mockRejectedValue(new Error('down'))],
  ])('goes to the Welcome when the server %s', async (_why, arrange) => {
    arrange();
    const { result, page } = mount();

    await arrive(result);

    expect(page.setStep.mock.calls).toEqual([['SUCCESS']]);
    expect(result.current.state).toBeNull();
  });

  it('gives up on a read after four seconds, and not before', async () => {
    vi.useFakeTimers();
    getSubRegions.mockReturnValue(new Promise(() => {}));
    const { result, page } = mount();
    let done;
    act(() => { done = result.current.continueAfterHome(); });

    await act(() => vi.advanceTimersByTimeAsync(3999));
    expect(page.setStep).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); await done; });

    expect(page.setStep).toHaveBeenCalledWith('SUCCESS');
  });

  it('starts with nothing chosen and nothing to choose from', () => {
    const { result } = mount();

    expect(result.current).toMatchObject({ state: null, selected: [], error: '', busy: false });
  });

  it.each([
    ['answers', () => {}, 'SUB_REGIONS'],
    ['fails', () => getSubRegions.mockRejectedValue(new Error('down')), 'SUCCESS'],
  ])('moves on at once and leaves no timer behind once the read %s', async (_how, arrange, step) => {
    vi.useFakeTimers();
    arrange();
    const { result, page } = mount();

    await arrive(result);

    expect(page.setStep).toHaveBeenCalledWith(step);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['is recorded', () => {}],
    ['cannot be recorded', () => markPostcodePromptDismissed.mockRejectedValue(new Error('down'))],
  ])('Skip suppresses the prompt first and carries on when the dismissal %s', async (_why, arrange) => {
    arrange();
    const { result, page } = mount();

    await act(() => result.current.skipHome());

    expect(page.suppressPostcodePrompt).toHaveBeenCalledTimes(1);
    expect(page.suppressPostcodePrompt.mock.invocationCallOrder[0])
      .toBeLessThan(markPostcodePromptDismissed.mock.invocationCallOrder[0]);
    expect(markInterestsDismissed).toHaveBeenCalledTimes(1);
    expect(page.setStep).toHaveBeenCalledWith('SUB_REGIONS');
  });

  it('saves the choice, busy meanwhile, then shows the Welcome', async () => {
    let answer;
    persistSubRegions.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { result, page } = mount();
    act(() => result.current.choose([12]));

    let done;
    act(() => { done = result.current.save(); });
    expect(result.current.busy).toBe(true);
    await act(async () => { answer({}); await done; });

    expect(persistSubRegions).toHaveBeenCalledWith([12]);
    expect(page.setStep).toHaveBeenCalledWith('SUCCESS');
    expect(result.current.busy).toBe(false);
  });

  it('a failed save says why and stays; the next attempt and the next visit start clean', async () => {
    persistSubRegions.mockRejectedValueOnce({ response: { data: { error: 'Not those.' } } });
    const { result, page } = mount();

    await act(() => result.current.save());
    expect(result.current).toMatchObject({ error: 'Not those.', busy: false });
    expect(page.setStep).not.toHaveBeenCalled();

    await arrive(result);
    expect(result.current.error).toBe('');

    persistSubRegions.mockRejectedValueOnce(new Error('network'));
    await act(() => result.current.save());
    expect(result.current.error).not.toBe('');
    await act(() => result.current.save());
    expect(result.current.error).toBe('');
  });
});
