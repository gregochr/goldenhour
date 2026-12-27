import React from 'react';
import PropTypes from 'prop-types';
import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';
import * as AuthApi from '../api/authApi.js';
import * as ForecastApi from '../api/forecastApi.js';
import * as SwrCache from '../utils/swrCache.js';

vi.mock('../api/authApi.js');
vi.mock('../api/forecastApi.js', () => ({ clearForecastDetailCache: vi.fn() }));
vi.mock('../utils/swrCache.js', () => ({ clearSwrCache: vi.fn() }));

/** The seven keys the provider owns, in the order every row of the tables below lists them. */
const KEYS = ['token', 'refresh', 'role', 'username', 'must_change', 'refresh_expires', 'marketing_opt_in'];
const FIELDS = [
  'token', 'refreshToken', 'role', 'username', 'mustChangePassword', 'marketingEmailOptIn',
  'sessionExpired', 'registrationPending', 'postcodePromptSuppressed', 'isAdmin',
];
const CALLBACKS = [
  'login', 'logout', 'changePassword', 'signInWithTokens', 'completeRegistration', 'finishRegistration',
  'suppressPostcodePrompt', 'refreshSession',
];

/** A whole session as the server answers one. */
const SERVED = {
  accessToken: 'access-2', refreshToken: 'refresh-2', role: 'ADMIN', username: 'bea',
  refreshExpiresAt: '2099-01-01T00:00:00Z', marketingEmailOptIn: false, passwordChangeRequired: true,
};

const SIGNED_OUT_STORE = [null, null, null, null, null, null, null];
const REMOVAL_ORDER = [
  'token', 'refresh', 'role', 'must_change', 'username', 'refresh_expires', 'marketing_opt_in', 'refresh_sending', 'refresh_sent',
];

let auth;
let log;

const seen = (value) => { auth = value; };

function Probe({ onRender }) {
  onRender(useAuth());
  return null;
}
Probe.propTypes = { onRender: PropTypes.func.isRequired };

function mount() {
  return render(<AuthProvider><Probe onRender={seen} /></AuthProvider>);
}

/** A reader already signed in, with the postcode prompt dismissed and registration under way. */
async function mountMidRegistration() {
  const view = mount();
  await act(async () => {
    auth.completeRegistration({
      accessToken: 'access-1', refreshToken: 'refresh-1', role: 'PRO_USER', username: 'al',
      refreshExpiresAt: '2098-01-01T00:00:00Z', marketingEmailOptIn: false,
    });
  });
  await act(async () => { auth.suppressPostcodePrompt(); });
  return view;
}

const stored = () => KEYS.map((key) => localStorage.getItem(`goldenhour_${key}`));
const state = () => FIELDS.map((field) => auth[field]);
const run = (action) => act(async () => { await action(); });
const fire = (name) => act(async () => { window.dispatchEvent(new Event(name)); });

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  log = [];
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AuthContext: storage and state after each way a session changes', () => {
  it.each([
    [
      'login',
      () => { AuthApi.login.mockResolvedValue(SERVED); return auth.login('bea', 'x', 'ts'); },
      ['access-2', 'refresh-2', 'ADMIN', 'bea', 'true', '2099-01-01T00:00:00Z', 'false'],
      ['access-2', 'refresh-2', 'ADMIN', 'bea', true, false, false, true, true, true],
      0,
    ],
    [
      'signInWithTokens',
      () => auth.signInWithTokens(SERVED),
      ['access-2', 'refresh-2', 'ADMIN', 'bea', 'false', '2099-01-01T00:00:00Z', 'false'],
      ['access-2', 'refresh-2', 'ADMIN', 'bea', false, false, false, true, true, true],
      1,
    ],
    [
      'refreshSession',
      () => {
        AuthApi.refreshAccessToken.mockResolvedValue({
          accessToken: 'access-3', refreshToken: 'refresh-3', refreshExpiresAt: '2097-01-01T00:00:00Z',
        });
        return auth.refreshSession();
      },
      ['access-3', 'refresh-3', 'PRO_USER', 'al', 'false', '2097-01-01T00:00:00Z', 'false'],
      ['access-3', 'refresh-3', 'PRO_USER', 'al', false, false, false, true, true, false],
      0,
    ],
    [
      'the session-expired event',
      () => window.dispatchEvent(new Event('goldenhour:session-expired')),
      // The interceptor that raises the event owns the storage; the provider clears memory and caches.
      ['access-1', 'refresh-1', 'PRO_USER', 'al', 'false', '2098-01-01T00:00:00Z', 'false'],
      [null, null, null, null, false, true, true, false, false, false],
      1,
    ],
    [
      'logout',
      () => auth.logout(),
      SIGNED_OUT_STORE,
      [null, null, null, null, false, true, false, false, false, false],
      1,
    ],
  ])('%s', async (_name, action, expectedStore, expectedState, clears) => {
    await mountMidRegistration();
    SwrCache.clearSwrCache.mockClear();
    ForecastApi.clearForecastDetailCache.mockClear();

    await run(action);

    expect(stored()).toEqual(expectedStore);
    expect(state()).toEqual(expectedState);
    expect(SwrCache.clearSwrCache).toHaveBeenCalledTimes(clears);
    expect(ForecastApi.clearForecastDetailCache).toHaveBeenCalledTimes(clears);
  });

  it('recounts the days left from the expiry a refresh brings', async () => {
    await mountMidRegistration();
    const before = auth.sessionDaysRemaining;
    AuthApi.refreshAccessToken.mockResolvedValue({
      accessToken: 'access-3', refreshExpiresAt: '2097-01-01T00:00:00Z',
    });

    await run(() => auth.refreshSession());

    expect(auth.sessionDaysRemaining).toBeLessThan(before);
  });

  it('leaves the days count alone when a new session answer carries no expiry', async () => {
    await mountMidRegistration();
    const before = auth.sessionDaysRemaining;
    const noExpiry = { ...SERVED };
    delete noExpiry.refreshExpiresAt;

    await run(() => auth.signInWithTokens(noExpiry));

    expect(auth.sessionDaysRemaining).toBe(before);
  });

  it('counts no days left once signed out or expired', async () => {
    await mountMidRegistration();
    expect(auth.sessionDaysRemaining).toBeGreaterThan(0);
    await fire('goldenhour:session-expired');
    expect(auth.sessionDaysRemaining).toBeNull();
  });
});

describe('AuthContext: the order of a sign-out', () => {
  it('removes the stored keys, clears both caches, then asks the server, with state already empty', async () => {
    await mountMidRegistration();
    const remove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function spied(key) {
      log.push(key);
      remove.call(this, key);
    });
    SwrCache.clearSwrCache.mockImplementation(() => log.push('swr'));
    ForecastApi.clearForecastDetailCache.mockImplementation(() => log.push('detail'));
    AuthApi.logout.mockImplementation((token) => {
      log.push(`api ${token}`);
      return new Promise(() => {});
    });

    await act(async () => { void auth.logout(); });

    expect(log).toEqual([...REMOVAL_ORDER.map((key) => `goldenhour_${key}`), 'swr', 'detail', 'api refresh-1']);
    expect(state()).toEqual([null, null, null, null, false, true, false, false, false, false]);
    expect(stored()).toEqual(SIGNED_OUT_STORE);
  });
});

describe('AuthContext: a sign-out under the first-login flag', () => {
  it('clears the flag from memory', async () => {
    mount();
    AuthApi.login.mockResolvedValue(SERVED);
    await run(() => auth.login('bea', 'x', 'ts'));
    expect(auth.mustChangePassword).toBe(true);

    await run(() => auth.logout());

    expect(auth.mustChangePassword).toBe(false);
  });
});

describe('AuthContext: storage is written before state', () => {
  it.each([
    ['login', () => { AuthApi.login.mockResolvedValue(SERVED); return auth.login('bea', 'x', 'ts'); }],
    ['signInWithTokens', () => auth.signInWithTokens(SERVED)],
  ])('%s leaves state alone when the last write fails', async (_name, action) => {
    mount();
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function spied(key, value) {
      if (key === 'goldenhour_marketing_opt_in') throw new Error('quota');
      set.call(this, key, value);
    });

    await act(async () => { await expect(async () => action()).rejects.toThrow('quota'); });

    expect(auth.token).toBeNull();
    expect(auth.role).toBeNull();
    expect(localStorage.getItem('goldenhour_token')).toBe('access-2');
  });
});

describe('AuthContext: identity and subscriptions', () => {
  it('keeps every callback and the value across renders, and every callback across state changes', async () => {
    const view = mount();
    const first = auth;
    view.rerender(<AuthProvider><Probe onRender={seen} /></AuthProvider>);
    expect(auth).toBe(first);

    await run(() => auth.completeRegistration(SERVED));
    await run(() => auth.suppressPostcodePrompt());
    await fire('goldenhour:session-expired');

    expect(auth).not.toBe(first);
    CALLBACKS.forEach((name) => expect(auth[name], name).toBe(first[name]));
  });

  it('subscribes to its four window events in order, once, and removes them on unmount', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const ours = (spy) => spy.mock.calls.map(([name]) => name).filter((name) => name.startsWith('goldenhour:'));
    const events = [
      'goldenhour:token-refreshed', 'goldenhour:password-change-required', 'goldenhour:session-expired',
      'goldenhour:session-gone',
    ];

    const view = mount();
    await run(() => auth.signInWithTokens(SERVED));
    expect(ours(add)).toEqual(events);
    expect(ours(remove)).toEqual([]);

    view.unmount();
    expect(ours(remove)).toEqual(events);
  });

  it('takes both tokens, and nothing else, from storage when the interceptor refreshes', async () => {
    await mountMidRegistration();
    localStorage.setItem('goldenhour_token', 'access-9');
    localStorage.setItem('goldenhour_refresh', 'refresh-9');
    localStorage.setItem('goldenhour_role', 'ADMIN');

    await fire('goldenhour:token-refreshed');

    expect(state()).toEqual(['access-9', 'refresh-9', 'PRO_USER', 'al', false, false, false, true, true, false]);
  });
});
