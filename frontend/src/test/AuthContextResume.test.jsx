/**
 * At start-up the app finishes a renewal a page left in flight, once, even with React's doubled effects.
 * The real provider and renewal module; authApi is a stub.
 */
import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fakeLockManager from './fakeLockManager.js';
import { reachServer, refreshAccessToken } from '../api/authApi.js';
import { SENDING_KEY, SENT_KEY } from '../api/sessionRenewal.js';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';

vi.mock('../api/authApi.js', () => ({
  login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(), reachServer: vi.fn(), refreshAccessToken: vi.fn(),
}));
vi.mock('../api/forecastApi.js', () => ({ clearForecastDetailCache: vi.fn() }));

const jwt = (serial) => `h.${btoa(JSON.stringify({ uid: 1, serial }))}.s`;

function Probe() {
  const { token, refreshToken } = useAuth();
  return <span data-testid="state">{`${token} ${refreshToken}`}</span>;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

describe('AuthContext: a renewal left in flight, at start-up', () => {
  const mount = () => render(<React.StrictMode><AuthProvider><Probe /></AuthProvider></React.StrictMode>);
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const leave = async (at, of = 'refresh-1') => {
    const hash = await sha256(of);
    localStorage.setItem(SENDING_KEY, hash);
    localStorage.setItem(SENT_KEY, JSON.stringify({ hash, at }));
  };

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    localStorage.setItem('goldenhour_token', jwt(1));
    localStorage.setItem('goldenhour_refresh', 'refresh-1');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    Object.defineProperty(navigator, 'locks', { value: fakeLockManager(), configurable: true });
    let ticks = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => { ticks += 1_000; return ticks; });
    reachServer.mockResolvedValue(undefined);
    refreshAccessToken.mockResolvedValue({ accessToken: jwt(2), refreshToken: 'refresh-2' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete navigator.locks;
    localStorage.clear();
  });

  it('is sent once and the app takes the new tokens', async () => {
    await leave(Date.now());

    mount();

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe(`${jwt(2)} refresh-2`));
    await settle();
    expect(refreshAccessToken.mock.calls).toEqual([['refresh-1', 10_000]]);
  });

  it('a resend that gets no answer keeps the session the app opened with', async () => {
    await leave(Date.now());
    refreshAccessToken.mockRejectedValue(new Error('Network Error'));

    mount();
    await waitFor(() => expect(refreshAccessToken).toHaveBeenCalledTimes(1));
    await settle();

    expect(localStorage.getItem('goldenhour_refresh')).toBe('refresh-1');
    expect(screen.getByTestId('state').textContent).toBe(`${jwt(1)} refresh-1`);
  });

  it('does not hold back the first paint', async () => {
    await leave(Date.now());
    refreshAccessToken.mockReturnValue(new Promise(() => {}));

    mount();

    expect(screen.getByTestId('state').textContent).toBe(`${jwt(1)} refresh-1`);
    // Let it reach the server, so its work does not run on into the next case.
    await waitFor(() => expect(refreshAccessToken).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['nothing left behind', async () => {}],
    ['one past the window', () => leave(Date.now() - 31_000)],
    ['a record of another token', () => leave(Date.now(), 'refresh-9')],
  ])('%s: nothing is sent and the session stays', async (_what, arrange) => {
    await arrange();

    mount();
    await settle();

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(reachServer).not.toHaveBeenCalled();
    expect(localStorage.getItem('goldenhour_refresh')).toBe('refresh-1');
  });

  it('without a LockManager nothing is sent at start-up', async () => {
    delete navigator.locks;
    await leave(Date.now());

    mount();
    await settle();

    expect(refreshAccessToken).not.toHaveBeenCalled();
  });
});
