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
    localStorage.clear();
  });

  async function mount() {
    render(<AuthProvider><Probe /></AuthProvider>);
    await settle();
  }

  const state = () => screen.getByTestId('state').textContent;

  it('the button pressed during a silent refresh takes its tokens and expiry, sending no second one', async () => {
    await mount();
    const data = apiClient.get('/api/data');
    await settle();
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
    fireEvent.click(screen.getByText('extend'));
    await settle();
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
    fireEvent.click(screen.getByText('extend'));
    await settle();

    await act(async () => { held[0].fail(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })); });
    await settle();

    expect(expired).toBe(1);
    expect(localStorage.getItem('goldenhour_refresh')).toBeNull();
    expect(state()).toBe('null null null');
  });

  it('a button press that the server cannot be reached for keeps the session', async () => {
    await mount();
    fireEvent.click(screen.getByText('extend'));
    await settle();

    await act(async () => { held[0].fail(new Error('Network Error')); });
    await settle();

    expect(refreshes).toBe(1);
    expect(expired).toBe(0);
    expect(localStorage.getItem('goldenhour_refresh')).toBe('refresh-1');
  });
});
