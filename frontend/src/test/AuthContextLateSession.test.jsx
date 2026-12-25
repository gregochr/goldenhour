import React, { StrictMode } from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';
import * as AuthApi from '../api/authApi.js';

vi.mock('../api/authApi.js');
vi.mock('../api/forecastApi.js', () => ({ clearForecastDetailCache: vi.fn() }));

/** A session as the server answers one; `n` tells the sessions of a test apart. */
const session = (n, extra = {}) => ({
  accessToken: `access-${n}`, refreshToken: `refresh-${n}`, role: 'PRO_USER', username: `reader-${n}`,
  ...extra,
});

/** Shows the context's session state and offers the actions that write it. */
function Probe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="state">
        {[auth.token, auth.refreshToken, auth.username, auth.mustChangePassword].map(String).join('|')}
      </span>
      <button onClick={() => auth.signInWithTokens(session(1))}>start</button>
      <button onClick={() => auth.login('b', 'x', 'ts')}>login</button>
      <button onClick={() => auth.changePassword('x', 'y', 'ts')}>change</button>
      <button onClick={() => auth.refreshSession()}>refresh</button>
      <button onClick={auth.logout}>logout</button>
    </div>
  );
}

const press = (name) => act(async () => { fireEvent.click(screen.getByText(name)); });
const state = () => screen.getByTestId('state').textContent;
const stored = () => ['token', 'refresh', 'username', 'must_change']
  .map((k) => localStorage.getItem(`goldenhour_${k}`));
const expire = () => act(async () => { window.dispatchEvent(new Event('goldenhour:session-expired')); });

/** Holds the given API call open; the returned function lets the server answer. */
function held(apiCall) {
  let answer;
  apiCall.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  return (data) => act(async () => { answer(data); });
}

const ACTIONS = [
  ['change', () => AuthApi.changePassword],
  ['refresh', () => AuthApi.refreshAccessToken],
];

describe('an answer that arrives after its session ended', () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.resetAllMocks();
    AuthApi.logout.mockResolvedValue();
    render(<StrictMode><AuthProvider><Probe /></AuthProvider></StrictMode>);
    await press('start');
  });

  describe.each(ACTIONS)('%s', (action, apiCall) => {
    it('stores nothing after a sign-out, and revokes the unwanted token', async () => {
      const answer = held(apiCall());
      await press(action);
      await press('logout');
      await answer(session(2));

      expect(state()).toBe('null|null|null|false');
      expect(stored()).toEqual([null, null, null, null]);
      expect(AuthApi.logout.mock.calls).toEqual([['refresh-1'], ['refresh-2', 'access-2']]);
    });

    it('stores nothing after the session expires', async () => {
      const answer = held(apiCall());
      await press(action);
      await expire();
      await answer(session(2));

      expect(state()).toBe('null|null|null|false');
      expect(localStorage.getItem('goldenhour_token')).not.toBe('access-2');
      expect(localStorage.getItem('goldenhour_refresh')).not.toBe('refresh-2');
      expect(AuthApi.logout.mock.calls).toEqual([['refresh-2', 'access-2']]);
    });

    it('leaves a later sign-in by another account alone', async () => {
      const answer = held(apiCall());
      await press(action);
      await press('logout');
      AuthApi.login.mockResolvedValue(session(3, { passwordChangeRequired: true }));
      await press('login');
      await answer(session(2));

      expect(state()).toBe('access-3|refresh-3|reader-3|true');
      expect(stored()).toEqual(['access-3', 'refresh-3', 'reader-3', 'true']);
      expect(AuthApi.logout.mock.calls).toEqual([['refresh-1'], ['refresh-2', 'access-2']]);
    });

    it('signs in on the new tokens when nobody signed out', async () => {
      const answer = held(apiCall());
      await press(action);
      await answer(session(2));

      expect(state()).toMatch(/^access-2\|refresh-2\|/);
      expect(stored().slice(0, 2)).toEqual(['access-2', 'refresh-2']);
      expect(AuthApi.logout).not.toHaveBeenCalled();
    });
  });

  it('keeps a later sign-in flagged when an older server answers with no session', async () => {
    const answer = held(AuthApi.changePassword);
    await press('change');
    await press('logout');
    AuthApi.login.mockResolvedValue(session(3, { passwordChangeRequired: true }));
    await press('login');
    await answer({ message: 'ok' });

    expect(state()).toBe('access-3|refresh-3|reader-3|true');
    expect(localStorage.getItem('goldenhour_must_change')).toBe('true');
    expect(AuthApi.logout.mock.calls).toEqual([['refresh-1']]);
  });

  it('counts each sign-out as it starts, not once the server has answered', async () => {
    await press('logout');
    await press('start');
    const answer = held(AuthApi.refreshAccessToken);
    await press('refresh');
    AuthApi.logout.mockReturnValue(new Promise(() => {}));
    await press('logout');
    await answer(session(2));

    expect(state()).toBe('null|null|null|false');
    expect(stored()).toEqual([null, null, null, null]);
  });

  it('swallows a failed revocation', async () => {
    const answer = held(AuthApi.changePassword);
    await press('change');
    await press('logout');
    AuthApi.logout.mockRejectedValue(new Error('offline'));
    await answer(session(2));

    expect(state()).toBe('null|null|null|false');
    expect(AuthApi.logout).toHaveBeenLastCalledWith('refresh-2', 'access-2');
  });
});
