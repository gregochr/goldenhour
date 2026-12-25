import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useStartRun from '../hooks/useStartRun.js';
import apiClient from '../api/axiosClient.js';

vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const KEYS = ['scheduled-batch', 'jfdi-batch', 'briefing', 'tide-data', 'tide-history', 'light-pollution'];

/** A state with every setter a spy. */
const liftedState = (overrides) => ({
  setRunStatus: vi.fn(), setRunningTide: vi.fn(), setRunningBackfill: vi.fn(), setRunningLightPollution: vi.fn(),
  setRunningBriefing: vi.fn(), setRunningScheduledBatch: vi.fn(), setRunningJfdiBatch: vi.fn(), ...overrides,
});

const mount = (runState) => renderHook(() => useStartRun({ runState, onRunStarted: vi.fn(), onFinished: vi.fn() }));

describe('useStartRun', () => {
  // The API reads an empty region list as every region.
  it.each(['scheduled-batch', 'jfdi-batch'])('sends nothing for %s with no region chosen', async (key) => {
    const runState = liftedState();
    const { result } = mount(runState);

    await act(async () => { result.current.start(key, []); });

    expect(apiClient.post).not.toHaveBeenCalled();
    expect(runState.setRunStatus).not.toHaveBeenCalled();
    expect(runState.setRunningScheduledBatch).not.toHaveBeenCalled();
    expect(runState.setRunningJfdiBatch).not.toHaveBeenCalled();
  });

  // The panel refuses a press itself; this is the hook's own refusal, for any other caller.
  it.each(KEYS)('sends nothing for %s while something is running', async (key) => {
    const runState = liftedState({ runningBriefing: true });
    const { result } = mount(runState);

    await act(async () => { result.current.start(key, null); });

    expect(result.current.anyRunning).toBe(true);
    expect(apiClient.post).not.toHaveBeenCalled();
    expect(runState.setRunStatus).not.toHaveBeenCalled();
  });
});
