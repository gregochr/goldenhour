import { describe, it, expect, vi, beforeEach } from 'vitest';
import apiClient from '../api/axiosClient.js';
import { getLowCloudBlend, setLowCloudBlend } from '../api/lowCloudBlendApi.js';

vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn(), put: vi.fn() } }));

describe('lowCloudBlendApi', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reads the settings with a limit on the wait', async () => {
    apiClient.get.mockResolvedValue({ data: { near: 1 } });

    await expect(getLowCloudBlend()).resolves.toEqual({ near: 1 });

    expect(apiClient.get).toHaveBeenCalledWith('/api/models/low-cloud-blend', { timeout: 30_000 });
  });

  it('saves one scope with a limit on the wait', async () => {
    apiClient.put.mockResolvedValue({ data: { near: 2 } });

    await expect(setLowCloudBlend('FURTHER', 'TWO_DAYS')).resolves.toEqual({ near: 2 });

    expect(apiClient.put).toHaveBeenCalledWith('/api/models/low-cloud-blend',
      { scope: 'FURTHER', setting: 'TWO_DAYS' }, { timeout: 90_000 });
  });
});
