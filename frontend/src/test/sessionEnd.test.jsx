/**
 * How a session ends, and what a tab shows afterwards: what expiry leaves in storage, the warning's expiry
 * after a renewal elsewhere, a tab whose session another tab has ended, and being offline. The real provider,
 * authApi and axios client over a fake transport.
 */
import React from 'react';
import {
  render, screen, act, renderHook, waitFor, fireEvent,
} from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fakeLockManager from './fakeLockManager.js';
import apiClient from '../api/axiosClient.js';
import { expireSession } from '../api/sessionRenewal.js';
import useHomeWrites from '../hooks/useHomeWrites.js';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';
import LoginPage from '../components/LoginPage.jsx';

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
  const signInHere = () => auth.signInWithTokens({
    accessToken: jwt(1, 1), refreshToken: 'r', role: 'PRO_USER', username: 'alice',
  });
  return (
    <>
      <button type="button" onClick={signInHere}>sign in here</button>
      <span data-testid="state">
        {[auth.username, auth.sessionDaysRemaining, auth.sessionExpired].map(String).join(' ')}
      </span>
    </>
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

afterEach(async () => {
  // A renewal left unanswered stays shared with the next test's requests.
  await act(async () => { held.forEach((request) => request.refuse()); });
  await settle();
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

    let atTheEvent;
    const look = () => { atTheEvent = Object.keys(localStorage); };
    window.addEventListener('goldenhour:session-expired', look);

    expireSession();
    window.removeEventListener('goldenhour:session-expired', look);

    expect(atTheEvent).toEqual([]);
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

/** A GET that storage changes under while it is on its way, and is then refused. */
async function refusedAfter(change) {
  const request = apiClient.get('/api/data').catch(() => {});
  await settle();
  change();
  await act(async () => { held[0].refuse(); });
  await request;
}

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
    await refusedAfter(anotherTabExpires);

    expect(state()).toBe('null null true');
  });

  it('never ends a newer session for a stale refusal', async () => {
    signedIn();
    await mount();
    await refusedAfter(() => {
      anotherTabExpires();
      signedIn({ uid: 2, name: 'bob' });
    });

    expect(state()).toBe('alice 3 false');
    expect(localStorage.getItem('goldenhour_token')).toBe(jwt(2, 1));
  });

  it('says nothing to a tab that was never signed in', async () => {
    await mount();

    await refusedAfter(() => {});

    expect(state()).toBe('null null false');
  });
});

describe('a refusal with no refresh token but a newer session stored', () => {
  it('leaves the reader signed in', async () => {
    signedIn();
    localStorage.removeItem('goldenhour_refresh');
    await mount();
    await refusedAfter(() => localStorage.setItem('goldenhour_token', jwt(1, 2)));

    expect(state()).toBe('alice 3 false');
  });

  it('ends a session signed in on this page once nothing is stored', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'sign in here' }));

    await refusedAfter(() => localStorage.clear());

    expect(state()).toBe('null null true');
  });
});

/** Holds account 1's renewal lock, as a tab in the middle of a renewal does; returns its release. */
function holdRenewalLock() {
  let release;
  void navigator.locks.request('goldenhour-refresh:1', () => new Promise((resolve) => { release = resolve; }));
  return () => release();
}

/** A GET refused while another tab holds the lock, so that its renewal is queued. */
async function refusedWhileQueued() {
  signedIn();
  await mount();
  const release = holdRenewalLock();
  const request = apiClient.get('/api/data').catch((e) => e.response?.status ?? e.message);
  await settle();
  await act(async () => { held[0].refuse(); });
  await settle();
  return { request, release };
}

const refreshes = () => sent.filter((call) => call.url === '/api/auth/refresh');
const online = (value) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);

describe('offline', () => {
  it('keeps the session and sends no refresh, then renews once back online', async () => {
    const { request, release } = await refusedWhileQueued();
    const onLine = online(false);

    await act(async () => { release(); });

    expect(await request).toBe(401);
    expect(refreshes()).toHaveLength(0);
    expect(state()).toBe('alice 3 false');
    expect(localStorage.getItem('goldenhour_refresh')).toBe('refresh-1-1');
    expect(localStorage.getItem('goldenhour_refresh_sending')).toBeNull();

    onLine.mockReturnValue(true);
    void apiClient.get('/api/data').catch(() => {});
    await settle();
    await act(async () => { held[1].refuse(); });

    await waitFor(() => expect(refreshes()).toHaveLength(1));
  });

  it('a browser that does not know is taken to be online', async () => {
    const { release } = await refusedWhileQueued();
    online(undefined);

    await act(async () => { release(); });

    await waitFor(() => expect(refreshes()).toHaveLength(1));
  });

  it('still replays with a token another tab renewed while this one waited', async () => {
    const { release } = await refusedWhileQueued();
    online(false);
    signedIn({ serial: 2 });

    await act(async () => { release(); });

    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({ url: '/api/data', method: 'get', bearer: `Bearer ${jwt(1, 2)}` });
    expect(refreshes()).toHaveLength(0);
  });
});

describe('a tab waiting on a renewal another tab is refused', () => {
  it('ends its session when the other tab has cleared it', async () => {
    const { request, release } = await refusedWhileQueued();
    localStorage.clear();

    await act(async () => { release(); });
    await request;

    await waitFor(() => expect(state()).toBe('null null true'));
    expect(refreshes()).toHaveLength(0);
  });

  it('rejects with the refusal itself when storage cannot be read', async () => {
    const { request, release } = await refusedWhileQueued();
    online(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });

    await act(async () => { release(); });

    expect(await request).toBe(401);
  });
});

describe('another account signs in elsewhere in this browser', () => {
  const stored = (key) => act(async () => {
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });

  it('ends this tab and leaves the other session as it is', async () => {
    signedIn();
    await mount();
    signedIn({ uid: 2, name: 'bob' });
    const bobs = { ...localStorage };

    await stored('goldenhour_token');

    expect(state()).toBe('null null true');
    expect({ ...localStorage }).toEqual(bobs);
    expect(sent).toEqual([]);
  });

  it.each([['the same account\'s new token', jwt(1, 2)], ['an unreadable token', 'x']])(
    'keeps this tab for %s', async (_, token) => {
      signedIn();
      await mount();
      localStorage.setItem('goldenhour_token', token);

      await stored('goldenhour_token');

      expect(state()).toBe('alice 3 false');
    },
  );

  it('ignores other keys', async () => {
    signedIn();
    await mount();
    signedIn({ uid: 2, name: 'bob', days: 30 });
    await stored('goldenhour_role');
    expect(state()).toBe('alice 3 false');

    signedIn({ serial: 2, days: 30 });
    await stored('goldenhour_role');

    expect(state()).toBe('alice 3 false');
  });

  it.each([['goldenhour_token'], ['goldenhour_refresh_expires']])(
    'does nothing to a signed-out tab on %s', async (key) => {
      await mount();
      signedIn({ uid: 2, name: 'bob' });
      if (key === 'goldenhour_refresh_expires') localStorage.setItem('goldenhour_token', 'x');

      await stored(key);

      expect(state()).toBe('null null false');
    },
  );

  it('stops listening to storage when unmounted', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const view = render(<AuthProvider><Probe /></AuthProvider>);
    const listener = add.mock.calls.find(([name]) => name === 'storage')[1];

    view.unmount();

    expect(remove).toHaveBeenCalledWith('storage', listener);
  });
});

describe('the sign-in page of an ended session', () => {
  it('says so once, politely, to a screen reader', async () => {
    render(<AuthProvider><LoginPage /></AuthProvider>);

    await act(async () => { window.dispatchEvent(new Event('goldenhour:session-expired')); });

    expect(screen.getByRole('status')).toHaveTextContent('You have been signed out. Please sign in again.');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
