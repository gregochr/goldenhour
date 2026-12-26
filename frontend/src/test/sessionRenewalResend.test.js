/**
 * The one resend of a refresh token left in flight (`sessionRenewal.js`), case by case. The server is a
 * stub: these pin what the browser sends, stores and ends.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fakeLockManager from './fakeLockManager.js';
import { logout, reachServer, refreshAccessToken } from '../api/authApi.js';
import { renewSession, SENDING_KEY, SENT_KEY } from '../api/sessionRenewal.js';

vi.mock('../api/authApi.js', () => ({ logout: vi.fn(), reachServer: vi.fn(), refreshAccessToken: vi.fn() }));

const TOKEN_KEY = 'goldenhour_token';
const REFRESH_KEY = 'goldenhour_refresh';
const NOW = 1_800_000_000_000;

function jwt(serial) {
  const part = (value) => btoa(JSON.stringify(value)).replace(/=+$/, '');
  return `${part({ alg: 'HS256' })}.${part({ uid: 1, serial })}.sig`;
}

const NEW_PAIR = { accessToken: jwt('new'), refreshToken: 'refresh-new', refreshExpiresAt: '2027-01-24T00:00:00Z' };
const failures = [
  ['a 401', { response: { status: 401 } }],
  ['a 500', { response: { status: 500 } }],
  ['a timeout', { code: 'ECONNABORTED' }],
  ['no answer', new Error('Network Error')],
];

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

describe('a refresh token left in flight', () => {
  let now;
  let hash;
  let ended;
  const onEnd = () => { ended += 1; };

  /** What a page that went away leaves: the record, and beside it when it was sent. */
  function leftBehind(sent = { hash, at: NOW }) {
    localStorage.setItem(SENDING_KEY, hash);
    if (sent !== null) localStorage.setItem(SENT_KEY, typeof sent === 'string' ? sent : JSON.stringify(sent));
  }
  const renew = (options) => renewSession('refresh-a', options);
  const stored = () => localStorage.getItem(REFRESH_KEY);
  const expectEnded = () => {
    expect(stored()).toBeNull();
    expect(ended).toBe(1);
    expect(localStorage.getItem(SENDING_KEY)).toBeNull();
    expect(localStorage.getItem(SENT_KEY)).toBeNull();
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    localStorage.clear();
    Object.defineProperty(navigator, 'locks', { value: fakeLockManager(), configurable: true });
    localStorage.setItem(TOKEN_KEY, jwt('old'));
    localStorage.setItem(REFRESH_KEY, 'refresh-a');
    hash = await sha256('refresh-a');
    ended = 0;
    window.addEventListener('goldenhour:session-expired', onEnd);
    now = NOW + 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    // The catch-up waits are bounded by this clock: let each pass at once.
    let ticks = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => { ticks += 1_000; return ticks; });
    refreshAccessToken.mockResolvedValue(NEW_PAIR);
    reachServer.mockResolvedValue(undefined);
    logout.mockResolvedValue(undefined);
  });

  afterEach(() => {
    window.removeEventListener('goldenhour:session-expired', onEnd);
    vi.restoreAllMocks();
    delete navigator.locks;
    localStorage.clear();
  });

  it.each([
    ['the moment it was sent', 0, true],
    ['30 s later', 30_000, true],
    ['a millisecond after the button too', 1, false],
  ])('%s it is resent once, with its own timeout', async (_when, age, expireOnFailure) => {
    leftBehind();
    now = NOW + age;

    expect(await renew({ expireOnFailure })).toEqual(NEW_PAIR);

    expect(refreshAccessToken.mock.calls).toEqual([['refresh-a', 10_000]]);
    expect(stored()).toBe('refresh-new');
    expect(ended).toBe(0);
    expect(localStorage.getItem(SENDING_KEY)).toBeNull();
    expect(localStorage.getItem(SENT_KEY)).toBeNull();
  });

  it.each([
    ['past the window', () => ({ hash, at: NOW }), 30_001],
    ['a clock set back', () => ({ hash, at: NOW }), -1],
    ['no time beside the record (an older build)', () => null, 0],
    ['a time for another token', () => ({ hash: 'other', at: NOW }), 0],
    ['no time in the entry', () => ({ hash }), 0],
    ['an entry that cannot be read', () => '{', 0],
    ['the resend already used', () => ({ hash, at: NOW, resent: true }), 0],
  ])('%s: nothing is sent and the session ends', async (_case, sent, age) => {
    leftBehind(sent());
    now = NOW + age;

    expect(await renew()).toBeNull();

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(reachServer).not.toHaveBeenCalled();
    expectEnded();
  });

  it('a server that cannot be reached: nothing sent, the resend kept for a later try', async () => {
    leftBehind();
    reachServer.mockRejectedValueOnce(new Error('Network Error'));

    await expect(renew({ expireOnFailure: true })).rejects.toThrow('Network Error');
    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(stored()).toBe('refresh-a');
    expect(ended).toBe(0);

    expect(await renew({ expireOnFailure: true })).toEqual(NEW_PAIR);
  });

  it('a health check that ends past the window: nothing is sent', async () => {
    leftBehind();
    reachServer.mockImplementation(async () => { now = NOW + 30_001; });

    expect(await renew()).toBeNull();

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expectEnded();
  });

  it('the resend is written down before it is sent, so nothing sends a third time', async () => {
    leftBehind();
    let atSend;
    refreshAccessToken.mockImplementation(() => {
      atSend = JSON.parse(localStorage.getItem(SENT_KEY));
      return new Promise(() => {});
    });

    void renew();
    await vi.waitFor(() => expect(refreshAccessToken).toHaveBeenCalledTimes(1));

    expect(atSend).toEqual({ hash, at: NOW, resent: true });
  });

  it('a resend that cannot be written down is not sent', async () => {
    leftBehind();
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
      if (key === SENT_KEY) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, key, value);
    });

    expect(await renew()).toBeNull();

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expectEnded();
  });

  it.each(failures)('a resend that gets %s ends the session', async (_what, error) => {
    leftBehind();
    refreshAccessToken.mockRejectedValue(error);

    expect(await renew()).toBeNull();

    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expectEnded();
  });

  it('a resend answered without a token ends the session', async () => {
    leftBehind();
    refreshAccessToken.mockResolvedValue('<!doctype html>');

    expect(await renew()).toBeNull();

    expectEnded();
  });

  it.each([
    ['a 502', { response: { status: 502 } }],
    ['no answer', new Error('Network Error')],
    ['a timeout', { code: 'ECONNABORTED' }],
  ])('at start-up, a resend that gets %s keeps the session; the next renewal ends it, sending nothing', async (_what, error) => {
    leftBehind();
    refreshAccessToken.mockRejectedValue(error);

    const both = await Promise.all([renew({ keepUnlessRefused: true }), renew({ keepUnlessRefused: true })]);

    expect(both).toEqual([null, null]);
    expect(stored()).toBe('refresh-a');
    expect(ended).toBe(0);
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);

    expect(await renew({ expireOnFailure: true })).toBeNull();

    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expectEnded();
  });

  it('at start-up, a refused resend ends the session', async () => {
    leftBehind();
    refreshAccessToken.mockRejectedValue({ response: { status: 401 } });

    expect(await renew({ keepUnlessRefused: true })).toBeNull();

    expectEnded();
  });

  it('two tabs waiting: the first resends once, the other takes its tokens', async () => {
    leftBehind();

    const both = await Promise.all([renew(), renew()]);

    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(both.map((tokens) => tokens?.refreshToken)).toEqual(['refresh-new', 'refresh-new']);
    expect(ended).toBe(0);
  });

  it('without a LockManager the token is sent as before, with no resend rules', async () => {
    delete navigator.locks;
    leftBehind(null);

    expect(await renew()).toEqual(NEW_PAIR);

    expect(refreshAccessToken.mock.calls).toEqual([['refresh-a']]);
    expect(reachServer).toHaveBeenCalledTimes(1);
  });

  it('signed out during the health check: nothing is sent or ended', async () => {
    leftBehind();
    reachServer.mockImplementation(async () => { localStorage.clear(); });

    expect(await renew()).toBeNull();

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(ended).toBe(0);
  });

  it('a sign-in while a failing resend is out: the new session is left alone', async () => {
    leftBehind();
    refreshAccessToken.mockImplementation(async () => {
      localStorage.setItem(REFRESH_KEY, 'refresh-other');
      throw new Error('Network Error');
    });

    expect(await renew()).toBeNull();

    expect(stored()).toBe('refresh-other');
    expect(ended).toBe(0);
  });

  const signInAsAnother = () => {
    localStorage.setItem(TOKEN_KEY, 'their-access');
    localStorage.setItem(REFRESH_KEY, 'their-refresh');
  };

  it('a sign-in as someone else during the health check: nothing is sent', async () => {
    leftBehind();
    reachServer.mockImplementation(async () => { signInAsAnother(); });

    expect(await renew()).toBeNull();

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(stored()).toBe('their-refresh');
  });

  it('a session ended during the health check: nothing is sent and the resend is not used', async () => {
    leftBehind();
    let gone = false;
    reachServer.mockImplementation(async () => { gone = true; });

    expect(await renew({ abandoned: () => gone })).toBeNull();

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(SENT_KEY))).toEqual({ hash, at: NOW });
  });

  it.each([
    ['a sign-out', () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(REFRESH_KEY); }, [null, null]],
    ['a sign-in as someone else', signInAsAnother, ['their-access', 'their-refresh']],
  ])('%s during a resend that succeeds: the new pair is signed out, the session left as it is', async (_what, happen, left) => {
    leftBehind();
    refreshAccessToken.mockImplementation(async () => { happen(); return NEW_PAIR; });

    expect(await renew()).toBeNull();

    expect(logout.mock.calls).toEqual([['refresh-new', NEW_PAIR.accessToken]]);
    expect([localStorage.getItem(TOKEN_KEY), stored()]).toEqual(left);
    expect(ended).toBe(0);
  });

  it('the caller’s session ending during a resend that succeeds: the new pair is signed out, not stored', async () => {
    leftBehind();
    let gone = false;
    refreshAccessToken.mockImplementation(async () => { gone = true; return NEW_PAIR; });

    expect(await renew({ abandoned: () => gone })).toBeNull();

    expect(logout.mock.calls).toEqual([['refresh-new', NEW_PAIR.accessToken]]);
    expect(stored()).toBe('refresh-a');
  });

  it('storage too full for the time still records the token, which is then never resent', async () => {
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
      if (key === SENT_KEY) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, key, value);
    });
    let atSend;
    refreshAccessToken.mockImplementation(async () => {
      atSend = localStorage.getItem(SENDING_KEY);
      return NEW_PAIR;
    });

    await renew();

    expect(atSend).toBe(hash);
  });

  it('the record is written before its time', async () => {
    const written = [];
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
      written.push(key);
      real.call(this, key, value);
    });

    await renew();

    expect(written.slice(0, 2)).toEqual([SENDING_KEY, SENT_KEY]);
  });

  it('a first send records its time beside the hash', async () => {
    let atSend;
    refreshAccessToken.mockImplementation(async () => {
      atSend = [localStorage.getItem(SENDING_KEY), JSON.parse(localStorage.getItem(SENT_KEY))];
      return NEW_PAIR;
    });

    await renew();

    expect(atSend).toEqual([hash, { hash, at: NOW + 1_000 }]);
  });

  it('a button press answered 5xx, pressed again: resent once', async () => {
    refreshAccessToken.mockRejectedValueOnce({ response: { status: 502 } });
    await expect(renew()).rejects.toEqual({ response: { status: 502 } });

    expect(await renew()).toEqual(NEW_PAIR);

    expect(refreshAccessToken.mock.calls).toEqual([['refresh-a'], ['refresh-a', 10_000]]);
    expect(ended).toBe(0);
  });

  it.each(failures)('a silent renewal answered with %s ends at once, with no resend', async (_what, error) => {
    refreshAccessToken.mockRejectedValue(error);

    await expect(renew({ expireOnFailure: true })).rejects.toBe(error);

    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expectEnded();
  });

  it('offline before the first send: nothing sent, nothing recorded, the session kept', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    await expect(renew({ expireOnFailure: true })).rejects.toThrow('Offline');

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(localStorage.getItem(SENDING_KEY)).toBeNull();
    expect(stored()).toBe('refresh-a');
  });

  it('a timed-out send is not resent', async () => {
    refreshAccessToken.mockRejectedValue({ code: 'ECONNABORTED' });

    await expect(renew()).rejects.toEqual({ code: 'ECONNABORTED' });

    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expectEnded();
  });
});
