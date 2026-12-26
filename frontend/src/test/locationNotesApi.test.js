import { describe, it, expect, vi, beforeEach } from 'vitest';
import apiClient from '../api/axiosClient.js';
import { fetchLocationNote, saveLocationNote, removeLocationNote } from '../api/locationNotesApi.js';

vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());

describe('locationNotesApi', () => {
  it('reads a note from its admin path, and a 204 as null', async () => {
    apiClient.get.mockResolvedValueOnce({ status: 200, data: { parkingText: 'Park here.' } });
    apiClient.get.mockResolvedValueOnce({ status: 204, data: '' });

    await expect(fetchLocationNote(7)).resolves.toEqual({ parkingText: 'Park here.' });
    await expect(fetchLocationNote(7)).resolves.toBeNull();
    expect(apiClient.get).toHaveBeenCalledWith('/api/admin/location-notes/7');
  });

  it('puts the whole note and returns it as stored', async () => {
    apiClient.put.mockResolvedValue({ data: { parkingText: 'Stored' } });

    await expect(saveLocationNote(7, { parkingText: 'x' })).resolves.toEqual({ parkingText: 'Stored' });
    expect(apiClient.put).toHaveBeenCalledWith('/api/admin/location-notes/7', { parkingText: 'x' });
  });

  it('deletes by location', async () => {
    apiClient.delete.mockResolvedValue({});

    await removeLocationNote(7);

    expect(apiClient.delete).toHaveBeenCalledWith('/api/admin/location-notes/7');
  });
});
