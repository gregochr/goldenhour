import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useRunCheck } from '../hooks/useRunCheck.js';

vi.mock('../api/skyRatingEvalApi', () => ({ startSkyEvalCheck: vi.fn() }));

import { startSkyEvalCheck } from '../api/skyRatingEvalApi';

beforeEach(() => {
  startSkyEvalCheck.mockReset();
});

describe('useRunCheck', () => {
  it('will not start a second, billed check while the first is in flight', async () => {
    startSkyEvalCheck.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useRunCheck({ expectRun: vi.fn(), load: vi.fn(), onStarted: vi.fn() }));
    await act(async () => { result.current.submit({}); });
    await act(async () => { result.current.submit({}); });
    expect(startSkyEvalCheck).toHaveBeenCalledTimes(1);
  });
});
