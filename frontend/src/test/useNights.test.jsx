import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useBriefingNights, useNights, NIGHTS_POLL_MS } from '../hooks/useNights.js';
import { getNights } from '../api/nightsApi.js';
import apiClient from '../api/axiosClient.js';

vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn() } }));
let mockStatus = null;
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: mockStatus }) }));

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
  it('keeps the held nights through an origin change, without another journey\'s figures', async () => {
    apiClient.get.mockResolvedValue({
      data: {
        currentNightEndsAt: null,
        nights: [{
          date: '2026-12-31',
          darkSky: { scored: true, verdict: 'WORTH_IT', best: { rating: 4 }, byTier: { 45: 1 }, order: [1] },
          aurora: null,
        }],
      },
    });
    const { result, rerender } = renderHook((props) => useNights(props), { initialProps: { originId: null } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    apiClient.get.mockRejectedValue(new Error('down'));
    await act(async () => { rerender({ originId: 4 }); });
    expect(result.current.status).toBe('failed');
    expect(result.current.data.nights[0].darkSky).toEqual({
      scored: true, verdict: null, best: null, byTier: {}, order: [1],
    });
  });
});

const scored = (rating, extra = {}) => ({
  data: {
    currentNightEndsAt: null,
    nights: [{
      date: '2026-12-31',
      darkSky: { scored: true, verdict: 'MAYBE', best: { rating }, byTier: {}, order: [1], ...extra },
      aurora: null,
    }],
  },
});

describe('when useNights asks, and what counts as a new run', () => {
  it('waits to be enabled, and asks again when the home or the drive times move', async () => {
    apiClient.get.mockResolvedValue(scored(3));
    const { rerender } = renderHook((props) => useNights(props), { initialProps: { enabled: false } });
    expect(apiClient.get).not.toHaveBeenCalled();
    await act(async () => { rerender({ enabled: true }); });
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    await act(async () => { rerender({ enabled: true, homeSettingsVersion: 1 }); });
    await act(async () => { rerender({ enabled: true, homeSettingsVersion: 1, driveTimesVersion: 1 }); });
    expect(apiClient.get).toHaveBeenCalledTimes(3);
  });

  it('moves the stamp for a changed rating, never for another origin\'s figures', async () => {
    apiClient.get.mockResolvedValue(scored(3));
    const { result, rerender } = renderHook((props) => useNights(props), { initialProps: {} });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    apiClient.get.mockResolvedValue(scored(5));
    await act(async () => { rerender({ originId: 4 }); });
    expect(result.current.stamp).toBe('');
    apiClient.get.mockResolvedValue(scored(2));
    await act(async () => { result.current.retry(); });
    expect(result.current.stamp).toBe('#1');
  });
});

describe('useBriefingNights', () => {
  it('treats the first alert status as the baseline and a later change as news', async () => {
    apiClient.get.mockResolvedValue(scored(3));
    const { rerender } = renderHook(() => useBriefingNights(null, null));
    await act(async () => {});
    mockStatus = { level: 'QUIET', active: false };
    await act(async () => { rerender(); });
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    mockStatus = { level: 'MODERATE', active: true };
    await act(async () => { rerender(); });
    expect(apiClient.get).toHaveBeenCalledTimes(2);
  });
});
