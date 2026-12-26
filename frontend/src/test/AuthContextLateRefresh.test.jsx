/**
 * Sign-out while both a silent refresh and a session answer of AuthContext's own are pending: the two
 * guards (the interceptor's and AuthContext's) together. The real client and authApi over a fake
 * transport.
 */
import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import apiClient from '../api/axiosClient.js';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';

vi.mock('../api/forecastApi.js', () => ({ clearForecastDetailCache: vi.fn() }));

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="state">{[auth.token, auth.refreshToken, auth.role].map(String).join('|')}</span>
      <button onClick={() => auth.changePassword('x', 'y', 'ts')}>change</button>
      <button onClick={() => auth.refreshSession()}>extend</button>
      <button onClick={auth.logout}>logout</button>
    </div>
  );
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
const press = async (name) => {
  fireEvent.click(screen.getByText(name));
  await settle();
};

describe('sign-out with a silent refresh and a session answer both pending', () => {
  const realAdapter = apiClient.defaults.adapter;
  let held;
  let revoked;
  let bearers;
  let dataSends;
  let expired;

  const onExpired = () => { expired += 1; };

  /** Holds `/refresh` and `/change-password`; refuses the data call's expired bearer. */
  function transport(config) {
    const answer = (data) => ({ status: 200, data, config, headers: {} });
    if (config.url === '/api/auth/refresh' || config.url === '/api/auth/change-password') {
      return new Promise((resolve) => held.push({ url: config.url, resolve: (data) => resolve(answer(data)) }));
    }
    // The button asks for the server before sending its token.
    if (config.url === '/actuator/health/container') return Promise.resolve(answer({ status: 'UP' }));
    if (config.url === '/api/auth/logout') {
      revoked.push(JSON.parse(config.data).refreshToken);
      bearers.push(config.headers.Authorization ?? null);
      return Promise.resolve(answer({}));
    }
    dataSends += 1;
    return Promise.reject({ response: { status: 401, data: {} }, config });
  }

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('goldenhour_token', 'access-1');
    localStorage.setItem('goldenhour_refresh', 'refresh-1');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    held = [];
    revoked = [];
    bearers = [];
    dataSends = 0;
    expired = 0;
    apiClient.defaults.adapter = transport;
    window.addEventListener('goldenhour:session-expired', onExpired);
  });

  afterEach(() => {
    window.removeEventListener('goldenhour:session-expired', onExpired);
    apiClient.defaults.adapter = realAdapter;
    localStorage.clear();
  });

  it.each(['change', 'extend'])('%s: nothing is stored, both new tokens are revoked, signed out', async (action) => {
    render(<AuthProvider><Probe /></AuthProvider>);
    const data = apiClient.get('/api/data').catch((error) => error.response.status);
    await settle();
    await press(action);
    await press('logout');

    // `extend` posts a /refresh of its own, so the answers are told apart by position.
    expect(held).toHaveLength(2);
    await act(async () => {
      held.forEach(({ resolve }, i) => resolve({
        accessToken: `access-${i + 2}`, refreshToken: `refresh-${i + 2}`, role: 'PRO_USER',
      }));
    });
    await settle();

    expect(await data).toBe(401);
    expect(dataSends).toBe(1);
    expect(screen.getByTestId('state').textContent).toBe('null|null|null');
    expect(['token', 'refresh', 'role'].map((k) => localStorage.getItem(`goldenhour_${k}`)))
      .toEqual([null, null, null]);
    expect(revoked.sort()).toEqual(['refresh-1', 'refresh-2', 'refresh-3']);
    expect(expired).toBe(0);
  });

  it.each(['change', 'extend'])('%s answering after someone else signed in revokes with its own bearer', async (action) => {
    render(<AuthProvider><Probe /></AuthProvider>);
    await press(action);
    await press('logout');
    localStorage.setItem('goldenhour_token', 'access-b');
    localStorage.setItem('goldenhour_refresh', 'refresh-b');

    await act(async () => {
      held[0].resolve({ accessToken: 'access-2', refreshToken: 'refresh-2', role: 'PRO_USER' });
    });
    await settle();

    expect(revoked).toEqual(['refresh-1', 'refresh-2']);
    expect(bearers[1]).toBe('Bearer access-2');
    expect(localStorage.getItem('goldenhour_token')).toBe('access-b');
  });
});
