import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { AxiosError } from 'axios';
import apiClient from '../api/axiosClient.js';
import useHomeWrites from '../hooks/useHomeWrites.js';

// The real settingsApi and axiosClient over a fake transport: what is pinned here is what leaves the browser.
const HOME = {
  homePostcode: 'DH1 3LE', homeLatitude: 54.77, homeLongitude: -1.57, localRadiusMiles: null,
};
const MORPETH = { postcode: 'NE61 1AA', latitude: 55.17, longitude: -1.69 };

let realAdapter;
let requests;

/** Holds every request until the test answers it, and gives up on it after the request's own timeout, if any. */
function transport(config) {
  return new Promise((resolve, reject) => {
    const answer = () => resolve({
      data: {}, status: 200, statusText: 'OK', headers: {}, config,
    });
    requests.push({ config, body: JSON.parse(config.data), answer });
    if (config.timeout) {
      setTimeout(() => reject(new AxiosError('timeout', 'ECONNABORTED', config)), config.timeout);
    }
  });
}

/** A home save that is still out, with a radius chosen behind it. */
async function homeSaveWithRadiusWaiting() {
  const { result } = renderHook(() => useHomeWrites(22));
  result.current.load(HOME);
  const outcomes = [];
  await act(async () => {
    outcomes.push(result.current.saveNewHome(MORPETH).catch((e) => e));
    outcomes.push(result.current.saveRadius(30).done.catch((e) => e));
  });
  return outcomes;
}

describe('useHomeWrites — what leaves the browser', () => {
  beforeEach(() => {
    realAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = transport;
    requests = [];
    localStorage.setItem('goldenhour_username', 'alice');
    localStorage.setItem('goldenhour_token', 'alice-token');
  });

  afterEach(() => {
    apiClient.defaults.adapter = realAdapter;
    localStorage.clear();
    vi.useRealTimers();
  });

  it.each([['someone else has signed in', 'bob'], ['the reader has signed out', null]])(
    'drops a waiting write when %s before its turn', async (_, now) => {
      const outcomes = await homeSaveWithRadiusWaiting();
      if (now) localStorage.setItem('goldenhour_username', now);
      else localStorage.removeItem('goldenhour_username');

      await act(async () => { requests[0].answer(); await Promise.all(outcomes); });

      expect(requests).toHaveLength(1);
      expect(await outcomes[1]).toBeInstanceOf(Error);
    },
  );

  it('sends a waiting write when only the token has changed, as a refresh changes it', async () => {
    await homeSaveWithRadiusWaiting();
    localStorage.setItem('goldenhour_token', 'alice-token-2');

    await act(async () => { requests[0].answer(); });

    expect(requests).toHaveLength(2);
    expect(requests[1].config.headers.Authorization).toBe('Bearer alice-token-2');
  });

  it('gives up on a request that never answers, so that the next write goes out', async () => {
    vi.useFakeTimers();
    const outcomes = await homeSaveWithRadiusWaiting();

    await act(async () => { await vi.advanceTimersByTimeAsync(9_999); });
    expect(requests).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });

    expect(requests.map((r) => r.body.postcode)).toEqual(['NE61 1AA', 'DH1 3LE']);
    expect((await outcomes[0]).code).toBe('ECONNABORTED');
  });
});
