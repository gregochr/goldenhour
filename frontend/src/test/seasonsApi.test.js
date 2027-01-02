/** The season endpoints (place-highlights-plan.md section 4): addresses, verbs and bodies. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import apiClient from '../api/axiosClient.js';
import {
  addSeason, deleteSeason, fetchAdminSeasons, fetchSeasons, updateSeason,
} from '../api/seasons.js';

vi.mock('../api/axiosClient.js', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

beforeEach(() => vi.clearAllMocks());

describe('the season API', () => {
  it('reads the served list and the admin list from their own addresses', async () => {
    apiClient.get.mockResolvedValue({ data: ['x'] });

    await expect(fetchSeasons()).resolves.toEqual(['x']);
    await expect(fetchAdminSeasons()).resolves.toEqual(['x']);
    expect(apiClient.get.mock.calls).toEqual([['/api/seasons'], ['/api/admin/seasons']]);
  });

  it('adds, replaces and deletes by an encoded code', async () => {
    apiClient.post.mockResolvedValue({ data: 'added' });
    apiClient.put.mockResolvedValue({ data: 'saved' });
    apiClient.delete.mockResolvedValue({});

    await expect(addSeason({ label: 'A' })).resolves.toBe('added');
    await expect(updateSeason('A/B', { label: 'B' })).resolves.toBe('saved');
    await deleteSeason('A/B');

    expect(apiClient.post).toHaveBeenCalledWith('/api/admin/seasons', { label: 'A' });
    expect(apiClient.put).toHaveBeenCalledWith('/api/admin/seasons/A%2FB', { label: 'B' });
    expect(apiClient.delete).toHaveBeenCalledWith('/api/admin/seasons/A%2FB');
  });
});
