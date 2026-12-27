import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useStartRun from '../hooks/useStartRun.js';
import apiClient from '../api/axiosClient.js';
import { claimPaidRun, runAnswer, startRunKey, startRunOut } from '../utils/paidRuns.js';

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

  const INLAND_LINE = 'The coastal half was not sent. Check the logs. Inland submitted: 42 requests';

  it.each([
    {
      name: 'inland went, with a run', failedHalf: 'coastal', jobRunId: 88, requestCount: 42,
      followed: [[88, `${INLAND_LINE}.`]], finished: [], line: `${INLAND_LINE}.`,
    },
    {
      name: 'coastal went, one request, with a run', failedHalf: 'inland', jobRunId: 88, requestCount: 1,
      followed: [[88, 'The inland half was not sent. Check the logs. Coastal submitted: 1 request.']], finished: [],
      line: 'The inland half was not sent. Check the logs. Coastal submitted: 1 request.',
    },
    {
      name: 'no run id, so the line carries the batch id', failedHalf: 'coastal', jobRunId: null, requestCount: 42,
      followed: [], finished: [[`${INLAND_LINE}, batch b-1.`]], line: `${INLAND_LINE}, batch b-1.`,
    },
  ])('a half not sent is said at the next opening: $name', async ({
    failedHalf, jobRunId, requestCount, followed, finished, line,
  }) => {
    apiClient.post.mockResolvedValue({ data: { jobRunId, batchId: 'b-1', requestCount, failedHalf } });
    const onRunStarted = vi.fn();
    const onFinished = vi.fn();
    const sending = liftedState();
    const { result } = renderHook(() => useStartRun({ runState: sending, onRunStarted, onFinished }));

    await act(async () => { result.current.start('scheduled-batch', [1]); });

    expect(onRunStarted.mock.calls).toEqual(followed);
    expect(onFinished.mock.calls).toEqual(finished);
    // The panel that sent it is closing, and does not take the line.
    expect(sending.setRunStatus.mock.calls).toEqual([[null]]);

    const reopened = liftedState();
    mount(reopened);
    expect(reopened.setRunStatus.mock.calls).toEqual([[{ type: 'error', message: line }]]);
  });

  it('keeps nothing for a whole batch', async () => {
    apiClient.post.mockResolvedValue({ data: { jobRunId: 88, batchId: 'b-1', requestCount: 42 } });
    const { result } = mount(liftedState());

    await act(async () => { result.current.start('scheduled-batch', [1]); });

    expect(runAnswer()).toBeNull();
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
