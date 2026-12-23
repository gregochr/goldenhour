import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api/axiosClient.js', () => ({
  default: { get: vi.fn() },
}));

import apiClient from '../api/axiosClient.js';
import { getTodaysLight } from '../api/lightApi.js';

describe('getTodaysLight', () => {
  beforeEach(() => vi.clearAllMocks());

  it('GETs the personal light endpoint and returns a body that has the times', async () => {
    const light = { label: 'Home', civilDawn: '07:11', sunrise: '07:54', sunset: '15:52', civilDusk: '16:34' };
    apiClient.get.mockResolvedValue({ status: 200, data: light });
    expect(await getTodaysLight()).toBe(light);
    expect(apiClient.get).toHaveBeenCalledWith('/api/user/settings/light', { timeout: 10000 });
  });

  it('sends the origin region as a query parameter when one is given', async () => {
    apiClient.get.mockResolvedValue({ data: { label: 'Keswick', civilDawn: '07:11', sunrise: '07:54', sunset: '15:52', civilDusk: '16:34' } });
    await getTodaysLight(3);
    expect(apiClient.get).toHaveBeenCalledWith('/api/user/settings/light', { params: { origin: 3 }, timeout: 10000 });
  });

  it.each([
    ['a 204 empty-string body', ''],
    ['a malformed 200 with no times', { label: 'Home' }],
    ['a malformed 200 with a sunrise only', { label: 'Home', sunrise: '07:54' }],
    ['a malformed 200 with no blue-hour times', { label: 'Home', sunrise: '07:54', sunset: '15:52' }],
    ['an undefined body', undefined],
    ['a null body', null],
  ])('resolves to null for %s', async (_n, data) => {
    apiClient.get.mockResolvedValue({ data });
    expect(await getTodaysLight()).toBeNull();
  });

  it('lets a failure reject instead of folding it onto null', async () => {
    apiClient.get.mockRejectedValue(new Error('offline'));
    await expect(getTodaysLight()).rejects.toThrow('offline');
  });
});
