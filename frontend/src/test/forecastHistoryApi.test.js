/**
 * The history read (forecast-moved-plan): one GET with the place, the date and the event, and the body as served.
 */
import { describe, it, expect, vi } from 'vitest';

vi.unmock('../api/forecastHistoryApi.js');
vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn() } }));

import apiClient from '../api/axiosClient.js';
import { fetchForecastHistory } from '../api/forecastHistoryApi.js';

describe('fetchForecastHistory', () => {
  it('asks for the place, date and event and returns the body', async () => {
    const body = { points: [], move: null, reason: null };
    apiClient.get.mockResolvedValue({ data: body });
    await expect(fetchForecastHistory(7, '2026-06-15', 'SUNSET')).resolves.toBe(body);
    expect(apiClient.get).toHaveBeenCalledWith('/api/forecast/history', {
      params: { locationId: 7, date: '2026-06-15', type: 'SUNSET' },
    });
  });
});
