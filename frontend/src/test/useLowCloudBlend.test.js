import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useLowCloudBlend from '../hooks/useLowCloudBlend.js';
import { getLowCloudBlend } from '../api/lowCloudBlendApi.js';
import { lowCloudBlendSaveOut } from '../utils/lowCloudBlendSaves.js';

vi.mock('../api/lowCloudBlendApi.js', () => ({ getLowCloudBlend: vi.fn(), setLowCloudBlend: vi.fn() }));
vi.mock('../utils/lowCloudBlendSaves.js', () => ({
  lowCloudBlendSaveOut: vi.fn(),
  takeLowCloudBlendFailure: vi.fn(() => null),
  lowCloudBlendFailureSaid: vi.fn(),
  sendLowCloudBlendSave: vi.fn(),
}));

const HELD = { near: { setting: 'RECORD' }, further: { setting: 'OFF' } };

describe('useLowCloudBlend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getLowCloudBlend.mockResolvedValue(HELD);
  });

  it('is not left held when the earlier save answers between the first draw and the load', async () => {
    // Out at the first draw (read by the state and the ref), gone by the time the effect asks.
    const entry = { save: Promise.resolve(HELD), failure: null };
    lowCloudBlendSaveOut.mockReturnValueOnce(entry).mockReturnValueOnce(entry).mockReturnValue(null);

    const { result } = renderHook(() => useLowCloudBlend());
    expect(result.current.saving).toBe(true);
    await act(async () => {});

    expect(result.current.saving).toBe(false);
    expect(result.current.served).toEqual(HELD);
  });
});
