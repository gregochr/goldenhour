/**
 * How a session ends, and what a tab shows afterwards: what expiry leaves in storage, the warning's expiry
 * after a renewal elsewhere, a tab whose session another tab has ended, and being offline. The real provider,
 * authApi and axios client over a fake transport.
 */
import React from 'react';
import { render, screen, act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fakeLockManager from './fakeLockManager.js';
import apiClient from '../api/axiosClient.js';
import { expireSession } from '../api/sessionRenewal.js';
import useHomeWrites from '../hooks/useHomeWrites.js';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';

vi.mock('../api/forecastApi.js', () => ({ clearForecastDetailCache: vi.fn() }));

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();
const jwt = (uid, serial) => `h.${btoa(JSON.stringify({ uid, serial }))}.s`;
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

let realAdapter;
let sent;
let held;

/** Refuses every request but an auth one with 401, when the test lets it. */
function transport(config) {
  sent.push({ url: config.url, method: config.method, bearer: config.headers.Authorization ?? null });
  return new Promise((resolve, reject) => {
    held.push({
      refuse: () => reject({ response: { status: 401, data: {} }, config }),
      answer: (data = {}) => resolve({ status: 200, data, config, headers: {} }),
    });
  });
}

function Probe() {
  const auth = useAuth();
  return (
    <span data-testid="state">
      {[auth.username, auth.sessionDaysRemaining, auth.sessionExpired].map(String).join(' ')}
    </span>
  );
}

const state = () => screen.getByTestId('state').textContent;

function signedIn({ uid = 1, name = 'alice', serial = 1, days = 3 } = {}) {
  localStorage.setItem('goldenhour_token', jwt(uid, serial));
  localStorage.setItem('goldenhour_refresh', `refresh-${uid}-${serial}`);
  localStorage.setItem('goldenhour_role', 'PRO_USER');
  localStorage.setItem('goldenhour_username', name);
  localStorage.setItem('goldenhour_refresh_expires', inDays(days));
}

async function mount() {
  render(<AuthProvider><Probe /></AuthProvider>);
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  sent = [];
  held = [];
  realAdapter = apiClient.defaults.adapter;
  apiClient.defaults.adapter = transport;
  Object.defineProperty(navigator, 'locks', { value: fakeLockManager(), configurable: true });
});

afterEach(() => {
  apiClient.defaults.adapter = realAdapter;
  delete navigator.locks;
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('what an expired session leaves behind', () => {
  it('removes every key of the session', () => {
    signedIn();
    localStorage.setItem('goldenhour_must_change', 'true');
    localStorage.setItem('goldenhour_marketing_opt_in', 'false');
    localStorage.setItem('goldenhour_refresh_sending', 'x');

    expireSession();

    expect(Object.keys(localStorage)).toEqual([]);
  });

  it.each([['nobody has signed in since', null], ['another reader has', 'bob']])(
    'never sends a waiting home write when %s', async (_, next) => {
      signedIn();
      const { result } = renderHook(() => useHomeWrites(22));
      result.current.load({ homePostcode: 'DH1 3LE', homeLatitude: 1, homeLongitude: 2 });
      let waiting;
      await act(async () => {
        void result.current.saveRadius(25).done.catch(() => {});
        waiting = result.current.saveRadius(30).done.catch((e) => e.message);
      });
      await act(async () => {
        void result.current.saveRadius(35).done.catch(() => {});
      });

      expireSession();
      if (next) signedIn({ uid: 2, name: next });
      await act(async () => { held[0].answer(); await waiting; });
      await settle();

      expect(sent).toHaveLength(1);
    },
  );
});

describe('the expiry warning after a renewal in another tab', () => {
  async function otherTabStores({ uid }) {
    signedIn({ uid, name: 'alice', serial: 2, days: 30 });
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'goldenhour_refresh_expires' }));
    });
  }

  it('counts from the new expiry for the same account', async () => {
    signedIn();
    await mount();

    await otherTabStores({ uid: 1 });

    expect(state()).toBe('alice 30 false');
  });

  it('takes nothing from another account', async () => {
    signedIn();
    await mount();

    await otherTabStores({ uid: 2 });

    expect(state()).toBe('alice 3 false');
  });
});

describe('a tab whose session another tab has ended', () => {
  const anotherTabExpires = () => localStorage.clear();

  it.each([['get'], ['post'], ['put']])('ends it too on its next %s', async (method) => {
    signedIn();
    await mount();
    anotherTabExpires();

    const request = apiClient[method]('/api/data').catch((e) => e.response.status);
    await settle();
    await act(async () => { held[0].refuse(); });

    expect(await request).toBe(401);
    expect(sent).toEqual([{ url: '/api/data', method, bearer: null }]);
    expect(state()).toBe('null null true');
  });

  it('ends it when the refusal is for a request already on its way', async () => {
    signedIn();
    await mount();
    const request = apiClient.get('/api/data').catch(() => {});
    await settle();
    anotherTabExpires();

    await act(async () => { held[0].refuse(); });
    await request;

    expect(state()).toBe('null null true');
  });

  it('never ends a newer session for a stale refusal', async () => {
    signedIn();
    await mount();
    const request = apiClient.get('/api/data').catch(() => {});
    await settle();
    anotherTabExpires();
    signedIn({ uid: 2, name: 'bob' });

    await act(async () => { held[0].refuse(); });
    await request;

    expect(state()).toBe('alice 3 false');
    expect(localStorage.getItem('goldenhour_token')).toBe(jwt(2, 1));
  });

  it('says nothing to a tab that was never signed in', async () => {
    await mount();
    const request = apiClient.get('/api/data').catch(() => {});
    await settle();

    await act(async () => { held[0].refuse(); });
    await request;

    expect(state()).toBe('null null false');
  });
});

describe('offline', () => {
  it('a refused request keeps the session and sends no refresh', async () => {
    signedIn();
    await mount();
    const request = apiClient.get('/api/data').catch((e) => e.response.status);
    await settle();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    await act(async () => { held[0].refuse(); });
    await settle();

    expect(sent.map((call) => call.url)).toEqual(['/api/data']);
    expect(await request).toBe(401);
    expect(state()).toBe('alice 3 false');
    expect(localStorage.getItem('goldenhour_refresh')).toBe('refresh-1-1');
  });
});
