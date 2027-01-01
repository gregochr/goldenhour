import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useLowCloudBlend from '../hooks/useLowCloudBlend.js';
import { getLowCloudBlend } from '../api/lowCloudBlendApi.js';
import {
  lowCloudBlendFailureSaid, lowCloudBlendSaveOut, sendLowCloudBlendSave, takeLowCloudBlendFailure,
} from '../utils/lowCloudBlendSaves.js';
import { deferred } from './askFixtures.js';

vi.mock('../api/lowCloudBlendApi.js', () => ({ getLowCloudBlend: vi.fn(), setLowCloudBlend: vi.fn() }));
vi.mock('../utils/lowCloudBlendSaves.js', () => ({
  lowCloudBlendSaveOut: vi.fn(),
  takeLowCloudBlendFailure: vi.fn(() => null),
  lowCloudBlendFailureSaid: vi.fn(),
  sendLowCloudBlendSave: vi.fn(),
}));

const HELD = { near: { setting: 'RECORD' }, further: { setting: 'OFF' } };

const settle = () => act(async () => {});

describe('useLowCloudBlend', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    takeLowCloudBlendFailure.mockReturnValue(null);
    getLowCloudBlend.mockResolvedValue(HELD);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('is not left held when the earlier save answers between the first draw and the load', async () => {
    // Out at the first draw (read by the state and the ref), gone by the time the effect asks.
    const entry = { save: Promise.resolve(HELD), failure: null };
    lowCloudBlendSaveOut.mockReturnValueOnce(entry).mockReturnValueOnce(entry).mockReturnValue(null);

    const { result } = renderHook(() => useLowCloudBlend());
    expect(result.current.saving).toBe(true);
    await settle();

    expect(result.current.saving).toBe(false);
    expect(result.current.served).toEqual(HELD);
  });

  it('takes no refusal when it is left before its read answers, so the next screen can say it', async () => {
    const read = deferred();
    getLowCloudBlend.mockReturnValue(read.promise);
    const { unmount } = renderHook(() => useLowCloudBlend());

    unmount();
    await act(async () => { read.resolve(HELD); });

    expect(takeLowCloudBlendFailure).not.toHaveBeenCalled();
  });

  it.each([
    ['lands', (save) => save.resolve(HELD)],
    ['fails', (save) => save.reject(new Error('no'))],
  ])('left before the earlier save %s: nothing is marked said and nothing is read again', async (_name, settleSave) => {
    const save = deferred();
    lowCloudBlendSaveOut.mockReturnValue({ save: save.promise, failure: 'Failed' });
    const { unmount } = renderHook(() => useLowCloudBlend());
    await settle();

    unmount();
    await act(async () => { settleSave(save); });

    expect(lowCloudBlendFailureSaid).not.toHaveBeenCalled();
    expect(getLowCloudBlend).toHaveBeenCalledTimes(1);
  });

  it('left while it reads back after an earlier save failed: nothing more is drawn', async () => {
    const save = deferred();
    const back = deferred();
    lowCloudBlendSaveOut.mockReturnValue({ save: save.promise, failure: 'Failed' });
    getLowCloudBlend.mockResolvedValueOnce(HELD).mockReturnValue(back.promise);
    const { result, unmount } = renderHook(() => useLowCloudBlend());
    await settle();
    await act(async () => { save.reject(new Error('no')); });
    expect(result.current.checking).toBe(true);

    unmount();
    await act(async () => { back.resolve(HELD); });

    expect(result.current.checking).toBe(true);
    expect(result.current.saving).toBe(true);
  });

  it('refuses a second save asked for in the same instant', async () => {
    sendLowCloudBlendSave.mockReturnValue({ save: new Promise(() => {}), failure: null });
    const { result } = renderHook(() => useLowCloudBlend());
    await settle();

    await act(async () => {
      void result.current.save('NEAR', 'RECORD');
      void result.current.save('NEAR', 'RESCUE');
    });

    expect(sendLowCloudBlendSave).toHaveBeenCalledTimes(1);
    expect(sendLowCloudBlendSave).toHaveBeenCalledWith('NEAR', 'RECORD');
  });

  it('survives being left while it reads back after its own failed save', async () => {
    const back = deferred();
    getLowCloudBlend.mockResolvedValueOnce(HELD).mockReturnValue(back.promise);
    sendLowCloudBlendSave.mockImplementation(() => ({ save: Promise.reject(new Error('no')), failure: 'Failed' }));
    const { result, unmount } = renderHook(() => useLowCloudBlend());
    await settle();
    let saving;
    await act(async () => { saving = result.current.save('NEAR', 'OFF'); });

    unmount();
    await act(async () => { back.resolve(HELD); });

    await expect(saving).resolves.toBeUndefined();
    expect(result.current.error).toBe('Failed');
  });
});
