import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRunCost, fetchRunTiming, fetchRunWeatherCalls } from '../api/runsApi.js';
import { getAskMetrics } from '../api/metricsApi.js';
import { apiErrorMessage } from '../utils/apiError.js';

/**
 * The shared shape of a Runs view that is fetched when its parameters change and again on Refresh, never on a timer
 * (the Cost and Timing views change slowly and a minute-by-minute poll would only redraw them): one served answer per
 * {@code key}. A change of key starts a fresh load (the old key's answer is never shown under the new one), an answer
 * for an old key or one that arrives after a newer one is dropped, and a failed refresh of an answer already on screen
 * keeps it (the error is reported beside it).
 *
 * @param {string} key what the request is for; a change of it is a new load
 * @param {() => Promise<object>} fetcher asks the server for that key
 * @param {boolean} enabled false makes the hook inert (another view is showing)
 * @returns {{data: object|null, loading: boolean, error: string|null, updatedAt: Date|null, refresh: () => void}}
 */
function useServed(key, fetcher, enabled) {
  const [state, setState] = useState({ key: null, data: null, error: null, updatedAt: null });
  const liveKey = useRef(key);
  const fetcherRef = useRef(fetcher);
  const requested = useRef(0);
  const applied = useRef(0);

  useEffect(() => {
    liveKey.current = key;
    fetcherRef.current = fetcher;
  });

  const load = useCallback(async () => {
    const requestKey = key;
    requested.current += 1;
    const seq = requested.current;
    try {
      const data = await fetcherRef.current();
      if (liveKey.current !== requestKey || seq < applied.current) return undefined;
      applied.current = seq;
      setState({ key: requestKey, data, error: null, updatedAt: new Date() });
      return true;
    } catch (err) {
      if (liveKey.current !== requestKey || seq < applied.current) return undefined;
      setState((prev) => ({
        key: requestKey,
        data: prev.key === requestKey ? prev.data : null,
        updatedAt: prev.key === requestKey ? prev.updatedAt : null,
        error: apiErrorMessage(err, err?.message || 'Failed to load'),
      }));
      return false;
    }
  }, [key]);

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  const current = state.key === key ? state : null;
  return {
    data: current?.data ?? null,
    loading: enabled && current == null,
    error: current?.error ?? null,
    updatedAt: current?.updatedAt ?? null,
    refresh: load,
  };
}

/**
 * The Cost trends view's data ({@code GET /api/admin/runs/cost}) for a period.
 *
 * @param {number|'all'} days 7, 14, 30, 60, 90 or {@code 'all'}
 * @param {{enabled?: boolean}} [options] {@code enabled: false} makes the hook inert
 * @returns {{data: object|null, loading: boolean, error: string|null, updatedAt: Date|null, refresh: () => void}}
 */
export function useRunsCost(days, { enabled = true } = {}) {
  return useServed(`cost:${days}`, () => fetchRunCost(days), enabled);
}

/**
 * The Timing view's data ({@code GET /api/admin/runs/timing}) for a type, range and measure.
 *
 * @param {string} type the display type
 * @param {number} days 30, 60 or 120
 * @param {'cycle'|'ready'} measure the measure
 * @param {{enabled?: boolean}} [options] {@code enabled: false} makes the hook inert
 * @returns {{data: object|null, loading: boolean, error: string|null, updatedAt: Date|null, refresh: () => void}}
 */
export function useRunsTiming(type, days, measure, { enabled = true } = {}) {
  return useServed(`timing:${type}:${days}:${measure}`, () => fetchRunTiming({ type, days, measure }), enabled);
}

/**
 * The Weather calls view's data ({@code GET /api/admin/runs/weather-calls}) for a range.
 *
 * @param {number} days 14, 30 or 60
 * @param {{enabled?: boolean}} [options] {@code enabled: false} makes the hook inert
 * @returns {{data: object|null, loading: boolean, error: string|null, updatedAt: Date|null, refresh: () => void}}
 */
export function useRunsWeatherCalls(days, { enabled = true } = {}) {
  return useServed(`weather:${days}`, () => fetchRunWeatherCalls(days), enabled);
}

/** The window of the Ask ready-questions panel, in UK civil days. */
export const ASK_METRICS_DAYS = 30;

/** The Ask figures, with a 404 (Ask switched off) served as {@code {off: true}} rather than as a failure. */
async function fetchAskMetrics() {
  try {
    const response = await getAskMetrics(ASK_METRICS_DAYS);
    return response.data;
  } catch (err) {
    if (err?.response?.status === 404) return { off: true };
    throw err;
  }
}

/**
 * The Ask ready-questions panel's data ({@code GET /api/admin/ask/metrics}).
 *
 * @param {{enabled?: boolean}} [options] {@code enabled: false} makes the hook inert
 * @returns {{data: object|null, loading: boolean, error: string|null, updatedAt: Date|null, refresh: () => void}}
 */
export function useAskMetrics({ enabled = true } = {}) {
  return useServed('ask', fetchAskMetrics, enabled);
}
