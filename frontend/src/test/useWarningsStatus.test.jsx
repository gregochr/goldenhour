import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useWarningsStatus from '../hooks/useWarningsStatus.js';
import { getWarningsStatus } from '../api/warningsAdminApi.js';

vi.mock('../api/warningsAdminApi.js', () => ({ getWarningsStatus: vi.fn() }));

const FAILED = 'Failed to load the warnings status';

/** A promise the test settles. */
const pending = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

/** Mounts the hook with the first read still out, then sends a second one. */
const twoOut = () => {
  const first = pending();
  const second = pending();
  getWarningsStatus.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const rootRef = { current: null };
  const hook = renderHook(() => useWarningsStatus(rootRef));
  act(() => { void hook.result.current.load(); });
  return { first, second, hook };
};

describe('useWarningsStatus', () => {
  beforeEach(() => vi.resetAllMocks());

  it('keeps the newer answer when the first read answers late', async () => {
    const { first, second, hook } = twoOut();

    await act(async () => { second.resolve({ id: 'newer' }); });
    await act(async () => { first.resolve({ id: 'older' }); });

    expect(hook.result.current.status).toEqual({ id: 'newer' });
    expect(hook.result.current.heldFocus.current).toBe(false);
  });

  it('says nothing of a first read that fails after a newer one answered', async () => {
    const { first, second, hook } = twoOut();

    await act(async () => { second.resolve({ id: 'newer' }); });
    await act(async () => { first.reject(new Error('late')); });

    expect(hook.result.current.error).toBeNull();
    expect(hook.result.current.status).toEqual({ id: 'newer' });
  });

  it('says nothing of a reload that fails after a later one answered', async () => {
    const older = pending();
    getWarningsStatus.mockResolvedValueOnce({ id: 'first' })
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce({ id: 'latest' });
    const rootRef = { current: null };
    const hook = renderHook(() => useWarningsStatus(rootRef));
    await waitFor(() => expect(hook.result.current.status).toEqual({ id: 'first' }));

    act(() => { void hook.result.current.load(); });
    await act(async () => { await hook.result.current.load(); });
    await act(async () => { older.reject(new Error('late')); });

    expect(hook.result.current.error).toBeNull();
    expect(hook.result.current.status).toEqual({ id: 'latest' });
  });

  it('says a newest read that failed', async () => {
    getWarningsStatus.mockRejectedValue(new Error('down'));
    const rootRef = { current: null };
    const hook = renderHook(() => useWarningsStatus(rootRef));

    await waitFor(() => expect(hook.result.current.error).toBe(FAILED));
  });
});
