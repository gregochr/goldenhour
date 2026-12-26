import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useStartRun from '../hooks/useStartRun.js';
import apiClient from '../api/axiosClient.js';
import { claimPaidRun, startRunKey, startRunOut } from '../utils/paidRuns.js';

vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const KEYS = ['scheduled-batch', 'jfdi-batch', 'briefing', 'tide-data', 'tide-history', 'light-pollution'];

/** A state with every setter a spy. */
const liftedState = () => ({ setRunStatus: vi.fn(), isHere: () => true });

const mount = (runState) => renderHook(() => useStartRun({ runState, onRunStarted: vi.fn(), onFinished: vi.fn() }));

describe('useStartRun', () => {
  // The API reads an empty region list as every region.
  it.each(['scheduled-batch', 'jfdi-batch'])('sends nothing for %s with no region chosen', async (key) => {
    const runState = liftedState();
    const { result } = mount(runState);

    await act(async () => { result.current.start(key, []); });

    expect(apiClient.post).not.toHaveBeenCalled();
    expect(runState.setRunStatus).not.toHaveBeenCalled();
    expect(startRunOut()).toBeNull();
  });

  it.each([
    ['a half not sent is said in the finishing line', 'coastal',
      'Scheduled batch submitted: 4 request(s), batch b-1. The coastal half was not sent. Check the logs.'],
    ['a whole batch opens its run', undefined, undefined],
  ])('%s', async (_name, failedHalf, line) => {
    apiClient.post.mockResolvedValue({
      data: { jobRunId: 88, batchId: 'b-1', requestCount: 4, failedHalf },
    });
    const onRunStarted = vi.fn();
    const onFinished = vi.fn();
    const { result } = renderHook(() => useStartRun({ runState: liftedState(), onRunStarted, onFinished }));

    await act(async () => { result.current.start('scheduled-batch', [1]); });

    expect(onFinished.mock.calls).toEqual(line ? [[line]] : []);
    expect(onRunStarted.mock.calls).toEqual(line ? [] : [[88]]);
  });

  // The panel refuses a press itself; this is the hook's own refusal, for any other caller.
  it.each(KEYS)('sends nothing for %s while something is running', async (key) => {
    claimPaidRun(startRunKey('briefing'));
    const runState = liftedState();
    const { result } = mount(runState);

    await act(async () => { result.current.start(key, null); });

    expect(result.current.anyRunning).toBe(true);
    expect(apiClient.post).not.toHaveBeenCalled();
    expect(runState.setRunStatus).not.toHaveBeenCalled();
  });
});
