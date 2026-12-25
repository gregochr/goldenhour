/**
 * "Refresh session" and the interceptor's silent refresh share one renewal lock, so they never send the
 * same single-use refresh token; whichever goes second takes the first one's tokens. The real client,
 * authApi and provider over a fake transport.
 */
import React from 'react';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fakeLockManager from './fakeLockManager.js';
import apiClient from '../api/axiosClient.js';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';

vi.mock('../api/forecastApi.js', () => ({ clearForecastDetailCache: vi.fn() }));

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="state">{[auth.token, auth.refreshToken, auth.sessionDaysRemaining].map(String).join(' ')}</span>
      <button onClick={() => auth.refreshSession().catch(() => {})}>extend</button>
      <button onClick={auth.logout}>sign out</button>
    </div>
  );
}

const jwt = (serial) => `h.${btoa(JSON.stringify({ uid: 1, serial }))}.s`;
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe('AuthContext — refreshSession and the silent refresh', () => {
  const realAdapter = apiClient.defaults.adapter;
  let held;
  let refreshes;
  let expired;
  const onExpired = () => { expired += 1; };
  const inThirtyDays = () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  function transport(config) {
    const answer = (data) => ({ status: 200, data, config, headers: {} });
    if (config.url === '/actuator/health/container') return Promise.resolve(answer({ status: 'UP' }));
    if (config.url === '/api/auth/refresh') {
      refreshes += 1;
      return new Promise((resolve, reject) => held.push({
        grant: () => resolve(answer({ accessToken: jwt(2), refreshToken: 'refresh-2', refreshExpiresAt: inThirtyDays() })),
        fail: (error) => reject(Object.assign(error, { config })),
      }));
    }
    if (config.headers.Authorization === `Bearer ${jwt(1)}`) {
      return Promise.reject({ response: { status: 401, data: {} }, config });
    }
    return Promise.resolve(answer({ ok: true }));
  }

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('goldenhour_token', jwt(1));
    localStorage.setItem('goldenhour_refresh', 'refresh-1');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    held = [];
    refreshes = 0;
    expired = 0;
    apiClient.defaults.adapter = transport;
    Object.defineProperty(navigator, 'locks', { value: fakeLockManager(), configurable: true });
    window.addEventListener('goldenhour:session-expired', onExpired);
  });

  afterEach(() => {
    window.removeEventListener('goldenhour:session-expired', onExpired);
    apiClient.defaults.adapter = realAdapter;
    delete navigator.locks;
    vi.restoreAllMocks();
    localStorage.clear();
  });

  async function mount() {
    render(<AuthProvider><Probe /></AuthProvider>);
    await settle();
  }

  const state = () => screen.getByTestId('state').textContent;

  /** Waits for the server to be asked: recording the token takes a hash, more than one timer tick. */
  const asked = () => waitFor(() => expect(held).toHaveLength(1));
  async function pressExtend() {
    fireEvent.click(screen.getByText('extend'));
    await asked();
  }

  it('the button pressed during a silent refresh takes its tokens and expiry, sending no second one', async () => {
    await mount();
    const data = apiClient.get('/api/data');
    await asked();
    fireEvent.click(screen.getByText('extend'));
    await settle();

    await act(async () => { held[0].grant(); });
    await settle();

    expect((await data).data).toEqual({ ok: true });
    // The button waits its turn, then hashes to look for the marker: more than one tick.
    await waitFor(() => expect(state()).toBe(`${jwt(2)} refresh-2 30`));
    expect(refreshes).toBe(1);
  });

  it('a silent refresh started during the button’s takes its token', async () => {
    await mount();
    await pressExtend();
    const data = apiClient.get('/api/data');
    await settle();

    await act(async () => { held[0].grant(); });
    await settle();

    expect((await data).data).toEqual({ ok: true });
    expect(refreshes).toBe(1);
    expect(expired).toBe(0);
  });

  it('a button press that gets no answer in time signs out, so the token is not sent again', async () => {
    await mount();
    await pressExtend();

    await act(async () => { held[0].fail(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })); });
    await waitFor(() => expect(expired).toBe(1));
    expect(localStorage.getItem('goldenhour_refresh')).toBeNull();
    expect(state()).toBe('null null null');
  });

  it('a button press that the server cannot be reached for keeps the session', async () => {
    await mount();
    await pressExtend();

    await act(async () => { held[0].fail(new Error('Network Error')); });
    await settle();

    expect(refreshes).toBe(1);
    expect(expired).toBe(0);
    expect(localStorage.getItem('goldenhour_refresh')).toBe('refresh-1');
  });
  it('a button press that never reached the server leaves no record behind', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await mount();
    await pressExtend();

    await act(async () => { held[0].fail(new Error('Network Error')); });
    await settle();

    expect(localStorage.getItem('goldenhour_refresh_sending')).toBeNull();
  });

  it('a button press the server answered with a refusal leaves no record behind', async () => {
    await mount();
    await pressExtend();

    await act(async () => {
      held[0].fail(Object.assign(new Error('429'), { response: { status: 429, data: {} } }));
    });
    await settle();

    expect(localStorage.getItem('goldenhour_refresh_sending')).toBeNull();
  });

  it('a button press that may have reached the server keeps the record, and sign-out clears it', async () => {
    await mount();
    await pressExtend();
    await act(async () => { held[0].fail(new Error('Network Error')); });
    await settle();
    expect(localStorage.getItem('goldenhour_refresh_sending')).toMatch(/^[0-9a-f]{64}$/);

    fireEvent.click(screen.getByText('sign out'));
    await settle();

    expect(localStorage.getItem('goldenhour_refresh_sending')).toBeNull();
  });

  it('a button press that cannot store its new tokens signs this browser out', async () => {
    const realSet = Storage.prototype.setItem;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
      if (key === 'goldenhour_token') throw new DOMException('full', 'QuotaExceededError');
      realSet.call(this, key, value);
    });
    await pressExtend();

    await act(async () => { held[0].grant(); });

    await waitFor(() => expect(state()).toContain('null null'));
  });

  it('after a silent renewal the open page shows the new expiry, so the warning goes', async () => {
    localStorage.setItem('goldenhour_refresh_expires', new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString());
    await mount();
    expect(state()).toContain(' refresh-1 2');
    const data = apiClient.get('/api/data');
    await asked();

    await act(async () => { held[0].grant(); });
    await data;

    await waitFor(() => expect(state()).toBe(`${jwt(2)} refresh-2 30`));
  });

});
