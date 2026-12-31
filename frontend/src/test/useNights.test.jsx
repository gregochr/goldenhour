import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useNights, NIGHTS_POLL_MS } from '../hooks/useNights.js';
import { getNights } from '../api/nightsApi.js';
import apiClient from '../api/axiosClient.js';

vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn() } }));

const reply = (date) => ({ data: { currentNightEndsAt: null, nights: [{ date }] } });

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe('getNights', () => {
  it('asks for the home nights with no parameter, and an away region with its origin', async () => {
    apiClient.get.mockResolvedValue(reply('2026-12-31'));
    await getNights();
    await getNights(4);
    expect(apiClient.get.mock.calls).toEqual([['/api/nights'], ['/api/nights', { params: { origin: 4 } }]]);
  });

  it('refuses a reply that is not the contract\'s shape', async () => {
    apiClient.get.mockResolvedValue({ data: '<html>' });
    await expect(getNights()).rejects.toThrow('unexpected reply');
  });
});

describe('useNights', () => {
  it('keeps the held data when the same reply comes back or a later request fails', async () => {
    apiClient.get.mockResolvedValue(reply('2026-12-31'));
    const { result, rerender } = renderHook((props) => useNights(props), { initialProps: { briefing: null } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const held = result.current.data;
    await act(async () => { rerender({ briefing: { generatedAt: 'a' } }); });
    expect(result.current.data).toBe(held);
    expect(result.current.stamp).toBe('a');
    apiClient.get.mockRejectedValue(new Error('down'));
    await act(async () => { rerender({ briefing: { generatedAt: 'b' } }); });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toBe(held);
  });

  it('reads as failed only with nothing held, and asks again on retry', async () => {
    apiClient.get.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useNights());
    await waitFor(() => expect(result.current.status).toBe('failed'));
    apiClient.get.mockResolvedValue(reply('2026-12-31'));
    await act(async () => { result.current.retry(); });
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('asks again every five minutes while the page is visible', async () => {
    vi.useFakeTimers();
    apiClient.get.mockResolvedValue(reply('2026-12-31'));
    renderHook(() => useNights());
    await act(async () => { await vi.advanceTimersByTimeAsync(NIGHTS_POLL_MS); });
    expect(apiClient.get).toHaveBeenCalledTimes(2);
  });
});

describe('useNights and the origin', () => {
  it('never shows one origin\'s nights as another\'s', async () => {
    apiClient.get.mockResolvedValue(reply('2026-12-31'));
    const { result, rerender } = renderHook((props) => useNights(props), { initialProps: { originId: null } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    apiClient.get.mockRejectedValue(new Error('down'));
    await act(async () => { rerender({ originId: 4 }); });
    expect(result.current.data).toBeNull();
    expect(result.current.status).toBe('failed');
  });
});
