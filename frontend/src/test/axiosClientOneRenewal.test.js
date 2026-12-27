/**
 * One renewal at a time, per browser: two tabs (two copies of the real client over one storage) never
 * send the same single-use refresh token, a 401 is never replayed as another account, and a renewal is
 * shared only between requests of one session. The server here rotates refresh tokens and treats a
 * reused one as theft, as the real one does.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fakeLockManager from './fakeLockManager.js';

const TOKEN_KEY = 'goldenhour_token';
const REFRESH_KEY = 'goldenhour_refresh';
const ROLE_KEY = 'goldenhour_role';
const EXPIRES_KEY = 'goldenhour_refresh_expires';
const REFRESH_URL = '/api/auth/refresh';
const LOGOUT_URL = '/api/auth/logout';
const HEALTH_URL = '/actuator/health/container';
const SENDING_KEY = 'goldenhour_refresh_sending';

const settleQueue = () => new Promise((resolve) => setTimeout(resolve, 0));
const answer = (config, data) => ({ status: 200, data, config, headers: {} });
const refusal = (config) => ({ response: { status: 401, data: {} }, config });

/** A promise with its resolver, so a test decides when the server answers. */
function gate() {
  let open;
  const opened = new Promise((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/** An access token shaped like the server's: a JWT whose payload carries `uid`. */
function jwt(uid, serial) {
  const part = (value) => btoa(JSON.stringify(value))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${part({ alg: 'HS256' })}.${part({ sub: `reader${uid}`, uid, serial })}.sig`;
}

const ALICE = 1;
const BOB = 2;
const EXPIRED_A = jwt(ALICE, 'old');
const EXPIRED_B = jwt(BOB, 'old');

describe('axiosClient — one renewal per session', () => {
  let sent;
  let spent;
  let owners;
  let serial;
  let theft;
  let held;
  let alsoExpired;
  let refreshFault;
  let healthStatus;
  let dispatchSpy;
  let tab1;
  let tab2;

  const calls = (url) => sent.filter((call) => call.url === url);
  const events = (type) => dispatchSpy.mock.calls.filter(([event]) => event.type === type);
  const stored = () => [localStorage.getItem(TOKEN_KEY), localStorage.getItem(REFRESH_KEY)];

  function signIn(access, refresh) {
    localStorage.setItem(TOKEN_KEY, access);
    localStorage.setItem(REFRESH_KEY, refresh);
    localStorage.setItem(ROLE_KEY, 'PRO_USER');
  }

  /** Rotates like the server: a second use of a token is theft. */
  function rotate(config) {
    const { refreshToken } = JSON.parse(config.data);
    if (spent.has(refreshToken)) {
      theft += 1;
      throw refusal(config);
    }
    spent.add(refreshToken);
    const uid = owners.get(refreshToken);
    serial += 1;
    const next = `refresh-${serial}`;
    owners.set(next, uid);
    return answer(config, {
      accessToken: jwt(uid, serial),
      refreshToken: next,
      refreshExpiresAt: '2027-01-24T00:00:00Z',
    });
  }

  /** The health read, settled as axios's own adapters settle: by the request's `validateStatus`. */
  async function health(config) {
    const hold = held.get(HEALTH_URL);
    if (hold) await hold.opened;
    if (healthStatus === null) throw Object.assign(new Error('Network Error'), { config });
    const response = { status: healthStatus, data: {}, config, headers: {} };
    if (config.validateStatus(healthStatus)) return response;
    throw Object.assign(new Error(`status ${healthStatus}`), { config, response });
  }

  async function transport(config) {
    const bearer = config.headers.Authorization ?? null;
    sent.push({ url: config.url, bearer, timeout: config.timeout, body: config.data });
    if (config.url === REFRESH_URL) {
      const body = JSON.parse(config.data);
      const hold = held.get(body.refreshToken);
      if (hold) await hold.opened;
      const fault = refreshFault;
      refreshFault = null;
      if (fault) return fault(config);
      return rotate(config);
    }
    if (config.url === LOGOUT_URL) return answer(config, {});
    if (config.url === HEALTH_URL) return health(config);
    if (bearer === null || bearer.endsWith(`${EXPIRED_A}`) || bearer.endsWith(`${EXPIRED_B}`)
        || bearer === 'Bearer opaque-old' || alsoExpired.has(bearer)) {
      const hold = held.get(config.url);
      if (hold) await hold.opened;
      throw refusal(config);
    }
    return answer(config, {});
  }

  async function newTab() {
    vi.resetModules();
    const client = (await import('../api/axiosClient.js')).default;
    client.defaults.adapter = transport;
    return client;
  }

  const useLocks = (locks) => Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });

  beforeEach(async () => {
    localStorage.clear();
    sent = [];
    spent = new Set();
    owners = new Map([['refresh-a', ALICE], ['refresh-b', BOB]]);
    serial = 0;
    theft = 0;
    held = new Map();
    alsoExpired = new Set();
    refreshFault = null;
    healthStatus = 200;
    useLocks(fakeLockManager());
    tab1 = await newTab();
    tab2 = await newTab();
    signIn(EXPIRED_A, 'refresh-a');
    dispatchSpy = vi.spyOn(window, 'dispatchEvent');
  });

  afterEach(() => {
    // A test that fails under fake timers must not leave the next one waiting on them.
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete navigator.locks;
    localStorage.clear();
  });

  describe('two tabs', () => {
    it('both refused at once: one refresh is sent, both replay with its token, nobody is signed out', async () => {
      await Promise.all([tab1.get('/one'), tab2.get('/two')]);

      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(theft).toBe(0);
      const fresh = localStorage.getItem(TOKEN_KEY);
      expect(calls('/one').map((c) => c.bearer)).toEqual([`Bearer ${EXPIRED_A}`, `Bearer ${fresh}`]);
      expect(calls('/two').map((c) => c.bearer)).toEqual([`Bearer ${EXPIRED_A}`, `Bearer ${fresh}`]);
      expect(events('goldenhour:token-refreshed')).toHaveLength(2);
      expect(events('goldenhour:session-expired')).toHaveLength(0);
      expect(calls(LOGOUT_URL)).toHaveLength(0);
    });

    describe('storage that has not caught up with the other tab', () => {
      /** The next `reads` reads of the refresh token still show the first tab's old session. */
      function lagStorage(reads) {
        const real = Storage.prototype.getItem;
        const old = { [TOKEN_KEY]: EXPIRED_A, [REFRESH_KEY]: 'refresh-a' };
        let left = reads;
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function getItem(key) {
          if (left > 0 && old[key]) {
            if (key === REFRESH_KEY) left -= 1;
            return old[key];
          }
          return real.call(this, key);
        });
      }

      async function renewedButStale(reads) {
        await tab1.get('/one');
        lagStorage(reads);
      }

      it('waits for it rather than sending the used token again', async () => {
        await renewedButStale(5);

        await tab2.get('/two');

        expect(calls(REFRESH_URL)).toHaveLength(1);
        expect(theft).toBe(0);
        expect(calls('/two').at(-1).bearer).not.toBe(`Bearer ${EXPIRED_A}`);
      });

      it('that never does: nothing is sent and nobody is signed out', async () => {
        await renewedButStale(Infinity);

        await expect(tab2.get('/two')).rejects.toMatchObject({ response: { status: 401 } });

        expect(calls(REFRESH_URL)).toHaveLength(1);
        expect(theft).toBe(0);
        expect(events('goldenhour:session-expired')).toHaveLength(0);
      });

      it('after the holder ended the session: the used token is still not sent', async () => {
        refreshFault = () => Promise.reject(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));
        await tab1.get('/one').catch(() => {});
        lagStorage(3);

        await expect(tab2.get('/two')).rejects.toBeDefined();

        expect(calls(REFRESH_URL)).toHaveLength(1);
      });
    });

    it('a marker for one token does not hold back the renewal of another', async () => {
      await tab1.get('/one');
      signIn(EXPIRED_B, 'refresh-b');

      await tab2.get('/two');

      expect(calls(REFRESH_URL)).toHaveLength(2);
    });

    it('a marker names the used token only by its hash', async () => {
      const requested = vi.spyOn(navigator.locks, 'request');

      await tab1.get('/one');

      const names = requested.mock.calls.map(([name]) => name);
      expect(names).toEqual(['goldenhour-refresh:1', expect.stringMatching(/^goldenhour-spent:[0-9a-f]{64}$/)]);
    });

    it('stores when the new refresh token expires', async () => {
      await tab1.get('/one');

      expect(localStorage.getItem(EXPIRES_KEY)).toBe('2027-01-24T00:00:00Z');
    });

    it('the refresh request carries its own timeout', async () => {
      await tab1.get('/one');

      expect(calls(REFRESH_URL)[0].timeout).toBe(40_000);
    });

    /** Tab 2 waits for the lock while tab 1's refresh is held. */
    async function bothWaiting() {
      held.set('refresh-a', gate());
      const results = Promise.allSettled([tab1.get('/one'), tab2.get('/two')]);
      // Sent, not merely queued: recording the token takes a hash, which a timer tick does not wait for.
      await vi.waitFor(() => expect(calls(REFRESH_URL)).toHaveLength(1));
      // Boxed: an async function that returned the promise itself would be awaited to its end.
      return { results };
    }

    const statuses = (results) => results.map((r) => r.reason?.response?.status);

    it('another account signed in while a tab waited: it sends nothing and leaves their session alone', async () => {
      const { results } = await bothWaiting();
      signIn(jwt(BOB, 'mine'), 'refresh-b');
      held.get('refresh-a').open();

      expect(statuses(await results)).toEqual([401, 401]);
      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(stored()).toEqual([jwt(BOB, 'mine'), 'refresh-b']);
      expect(calls('/two')).toHaveLength(1);
      expect(events('goldenhour:session-expired')).toHaveLength(0);
    });

    it('signed out while a tab waited: it sends nothing and stores nothing', async () => {
      const { results } = await bothWaiting();
      localStorage.clear();
      held.get('refresh-a').open();

      expect(statuses(await results)).toEqual([401, 401]);
      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(stored()).toEqual([null, null]);
      expect(events('goldenhour:session-expired')).toHaveLength(0);
    });

    it.each([
      ['gets no answer in time', () => Promise.reject(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }))],
      ['is refused', (config) => Promise.reject(refusal(config))],
    ])('a refresh that %s ends the session once, and the waiting tab never sends the token again', async (_how, fault) => {
      refreshFault = fault;
      const { results } = await bothWaiting();
      held.get('refresh-a').open();

      expect(statuses(await results)).toEqual([401, 401]);
      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(stored()).toEqual([null, null]);
      expect(events('goldenhour:session-expired')).toHaveLength(1);
    });

    it('a caller whose session ended while it waited takes none of the other tab’s tokens', async () => {
      held.set('refresh-a', gate());
      const first = tab1.get('/one');
      await vi.waitFor(() => expect(calls(REFRESH_URL)).toHaveLength(1));
      const { renewSession } = await import('../api/sessionRenewal.js');
      let ended = false;
      const second = renewSession('refresh-a', { abandoned: () => ended });
      ended = true;
      held.get('refresh-a').open();

      expect(await second).toBeNull();
      await first;
    });

    it('a lock manager that refuses the request does not end the session: the refresh runs anyway', async () => {
      useLocks({ request: () => Promise.reject(new DOMException('no', 'SecurityError')) });

      await tab1.get('/one');

      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(events('goldenhour:session-expired')).toHaveLength(0);
    });

    it('without a LockManager one tab still renews and replays', async () => {
      delete navigator.locks;

      await tab1.get('/one');

      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(calls('/one')).toHaveLength(2);
    });
  });

  describe('a 401 handled after somebody else signed in', () => {
    /** The answer to a request sent by the first reader arrives once the second is signed in. */
    async function lateRefusal(before, after, send = (client) => client.post('/write', {})) {
      signIn(before, 'refresh-a');
      if (before === null) localStorage.removeItem(TOKEN_KEY);
      held.set('/write', gate());
      const result = send(tab1).then(() => 'sent', (error) => error.response.status);
      await settleQueue();
      signIn(after, 'refresh-b');
      held.get('/write').open();
      return result;
    }

    it('is not refreshed and not replayed, and the new session is untouched', async () => {
      const newer = jwt(BOB, 'mine');

      expect(await lateRefusal(EXPIRED_A, newer)).toBe(401);
      expect(calls('/write')).toHaveLength(1);
      expect(calls(REFRESH_URL)).toHaveLength(0);
      expect(stored()).toEqual([newer, 'refresh-b']);
      expect(events('goldenhour:session-expired')).toHaveLength(0);
    });

    it('a request sent with no token is not replayed as the reader who signed in', async () => {
      expect(await lateRefusal(null, jwt(BOB, 'mine'))).toBe(401);
      expect(calls('/write')).toHaveLength(1);
      expect(calls(REFRESH_URL)).toHaveLength(0);
    });

    it('a token that cannot be read, and is no longer the stored one, is not replayed', async () => {
      expect(await lateRefusal('opaque-old', jwt(BOB, 'mine'))).toBe(401);
      expect(calls('/write')).toHaveLength(1);
      expect(calls(REFRESH_URL)).toHaveLength(0);
    });

    it('the same account with a newer token already stored is replayed with it, with no renewal', async () => {
      const newer = jwt(ALICE, 'newer');

      expect(await lateRefusal(EXPIRED_A, newer)).toBe('sent');
      expect(calls(REFRESH_URL)).toHaveLength(0);
      expect(calls('/write').map((c) => c.bearer)).toEqual([`Bearer ${EXPIRED_A}`, `Bearer ${newer}`]);
    });

    it('accounts are read from base64url tokens too', async () => {
      // A subject whose encoding uses the two characters base64 and base64url disagree on.
      const awkward = (uid) => jwt(uid, '>>>???~~~');
      expect(awkward(ALICE).split('.')[1]).toMatch(/[-_]/);
      alsoExpired.add(`Bearer ${awkward(ALICE)}`);

      expect(await lateRefusal(awkward(ALICE), awkward(BOB))).toBe(401);
      expect(calls('/write')).toHaveLength(1);
    });
  });

  describe('the lock, the marker and the record of a token being sent', () => {
    const sha256 = async (text) => Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
    const markerHeld = async () => {
      const { held: locks } = await navigator.locks.query();
      return locks.some((lock) => lock.name.startsWith('goldenhour-spent:'));
    };
    const status = (request) => request.then(() => 'sent', (error) => error.response?.status ?? 'failed');
    /** Yields until the condition holds: hashing does not finish within a timer tick. */
    const until = (check) => vi.waitFor(async () => expect(await check()).toBe(true));
    const sendingNow = () => calls(REFRESH_URL).length === 1;

    it('tokens nobody can read share one lock of their own', async () => {
      signIn('opaque-old', 'refresh-a');
      const requested = vi.spyOn(navigator.locks, 'request');

      await status(tab1.get('/one'));

      expect(requested.mock.calls[0][0]).toBe('goldenhour-refresh:unknown');
    });

    it('the marker is a shared lock, held for half a minute', async () => {
      const requested = vi.spyOn(navigator.locks, 'request');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

      await tab1.get('/one');
      expect(requested.mock.calls[1][1]).toEqual({ mode: 'shared' });
      await vi.advanceTimersByTimeAsync(29_000);
      expect(await markerHeld()).toBe(true);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await markerHeld()).toBe(false);
      vi.useRealTimers();
    });

    it('a token answered after its session changed is still marked as used', async () => {
      held.set('refresh-a', gate());
      const first = status(tab1.get('/one'));
      await until(sendingNow);
      signIn(jwt(BOB, 'mine'), 'refresh-b');
      held.get('refresh-a').open();
      await first;

      expect(await markerHeld()).toBe(true);
    });

    it('unreadable tokens are not taken over from another tab', async () => {
      signIn('opaque-old', 'refresh-a');
      held.set('refresh-a', gate());
      const one = status(tab1.get('/one'));
      const two = status(tab2.get('/two'));
      await until(sendingNow);
      signIn('opaque-other', 'refresh-b');
      held.get('refresh-a').open();

      expect(await two).toBe(401);
      expect(calls('/two')).toHaveLength(1);
      await one;
    });

    it('a sign-out while the marker is being taken is not undone, and nothing is replayed', async () => {
      const real = navigator.locks.request;
      vi.spyOn(navigator.locks, 'request').mockImplementation((name, options, callback) => {
        if (name.startsWith('goldenhour-spent:')) localStorage.clear();
        return real(name, options, callback);
      });

      expect(await status(tab1.post('/write', {}))).toBe(401);
      expect(calls('/write')).toHaveLength(1);
      expect(events('goldenhour:token-refreshed')).toHaveLength(0);
    });

    it('tokens that cannot be stored are dropped with the used ones, so nothing sends them later', async () => {
      const realSet = Storage.prototype.setItem;
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
        if (key === TOKEN_KEY) throw new DOMException('full', 'QuotaExceededError');
        realSet.call(this, key, value);
      });

      expect(await status(tab1.get('/one'))).toBe('sent');

      expect(stored()).toEqual([null, null]);
      expect(localStorage.getItem(SENDING_KEY)).toBeNull();
    });

    it('records the token’s hash while it is being sent, and clears it after the answer', async () => {
      held.set('refresh-a', gate());
      const one = status(tab1.get('/one'));
      await until(sendingNow);

      expect(localStorage.getItem(SENDING_KEY)).toBe(await sha256('refresh-a'));
      held.get('refresh-a').open();
      await one;
      expect(localStorage.getItem(SENDING_KEY)).toBeNull();
    });

    it('a token left as being sent by a page that went away is not sent again: the session ends here', async () => {
      localStorage.setItem(SENDING_KEY, await sha256('refresh-a'));
      let now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => { now += 1_000; return now; });

      expect(await status(tab1.get('/one'))).toBe(401);

      expect(calls(REFRESH_URL)).toHaveLength(0);
      expect(stored()).toEqual([null, null]);
      expect(localStorage.getItem(SENDING_KEY)).toBeNull();
      expect(events('goldenhour:session-expired')).toHaveLength(1);
    });

    it('a record of some other token stops nothing', async () => {
      localStorage.setItem(SENDING_KEY, await sha256('refresh-b'));

      expect(await status(tab1.get('/one'))).toBe('sent');
    });

    it('a record that cannot be written does not stop the renewal', async () => {
      const realSet = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
        if (key === SENDING_KEY) throw new DOMException('full', 'QuotaExceededError');
        realSet.call(this, key, value);
      });

      expect(await status(tab1.get('/one'))).toBe('sent');
    });

    it('a sign-out while the record is written sends nothing: the token is revoked by then', async () => {
      const realSet = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
        realSet.call(this, key, value);
        if (key === SENDING_KEY) localStorage.removeItem(REFRESH_KEY);
      });

      expect(await status(tab1.get('/one'))).toBe(401);
      expect(calls(REFRESH_URL)).toHaveLength(0);
      expect(localStorage.getItem(SENDING_KEY)).toBeNull();
    });

    it('a lock that never comes is given up after a minute, longer than a holder’s health check and refresh together: nothing sent, session kept', async () => {
      void navigator.locks.request('goldenhour-refresh:1', {}, () => new Promise(() => {}));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const one = status(tab1.get('/one'));

      // A holder can take 52 s: 8 s health check, 40 s refresh and two 2 s catch-ups.
      await vi.advanceTimersByTimeAsync(53_000);
      expect(await Promise.race([one, Promise.resolve('waiting')])).toBe('waiting');
      await vi.advanceTimersByTimeAsync(6_000);
      expect(events('goldenhour:session-expired')).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(2_000);

      expect(await one).toBe(401);
      expect(calls(REFRESH_URL)).toHaveLength(0);
      expect(stored()).toEqual([EXPIRED_A, 'refresh-a']);
      vi.useRealTimers();
    });

    it('waiting for storage is bounded by the clock, not by counting timers a hidden tab slows', async () => {
      await tab1.get('/one');
      const real = Storage.prototype.getItem;
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function getItem(key) {
        if (key === REFRESH_KEY) return 'refresh-a';
        if (key === TOKEN_KEY) return EXPIRED_A;
        return real.call(this, key);
      });
      let now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => { now += 1_500; return now; });
      const timers = vi.spyOn(globalThis, 'setTimeout');

      expect(await status(tab2.get('/two'))).toBe(401);
      expect(timers.mock.calls.filter(([, ms]) => ms === 10).length).toBeLessThan(3);
    });
  });

  describe('the “Refresh session” button: the server is asked for first', () => {
    const button = async () => (await import('../api/sessionRenewal.js')).renewSession('refresh-a');
    const outcome = (request) => request.then((tokens) => (tokens ? 'renewed' : 'ended'), () => 'failed');
    const record = () => localStorage.getItem(SENDING_KEY);
    const clockRuns = () => {
      let now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => { now += 1_000; return now; });
    };

    beforeEach(() => signIn(jwt(ALICE, 'live'), 'refresh-a'));

    it.each([
      ['cannot be reached', null],
      ['is down behind its proxy', 502],
      ['is up but its database is not', 503],
    ])('a server that %s: nothing sent, nothing recorded, and the next press works', async (_how, status) => {
      healthStatus = status;

      expect(await outcome(button())).toBe('failed');
      expect(calls(REFRESH_URL)).toHaveLength(0);
      expect(record()).toBeNull();
      expect(stored()).toEqual([jwt(ALICE, 'live'), 'refresh-a']);
      expect(events('goldenhour:session-expired')).toHaveLength(0);

      healthStatus = 200;
      expect(await outcome(button())).toBe('renewed');
    });

    it('any other answer shows the server is there', async () => {
      healthStatus = 404;

      expect(await outcome(button())).toBe('renewed');
    });

    it('the check is a short GET with nothing of the session in its body', async () => {
      await button();

      expect(calls(HEALTH_URL)).toEqual([expect.objectContaining({ timeout: 8_000, body: undefined })]);
    });

    it('a silent renewal makes no such check', async () => {
      signIn(EXPIRED_A, 'refresh-a');

      await tab1.get('/one');

      expect(calls(HEALTH_URL)).toHaveLength(0);
    });

    it.each([['with', true], ['without', false]])('signed out during the check, %s locks: nothing is sent', async (_how, locks) => {
      if (!locks) delete navigator.locks;
      held.set(HEALTH_URL, gate());
      const pressed = outcome(button());
      await vi.waitFor(() => expect(calls(HEALTH_URL)).toHaveLength(1));
      localStorage.clear();
      held.get(HEALTH_URL).open();

      expect(await pressed).toBe('ended');
      expect(calls(REFRESH_URL)).toHaveLength(0);
    });

    it.each([502, 504, 500])('a %i answer may follow a rotation: past the resend window the token is never sent again', async (status) => {
      refreshFault = (config) => Promise.reject({ response: { status, data: {} }, config });
      expect(await outcome(button())).toBe('failed');
      expect(record()).not.toBeNull();
      clockRuns();
      const later = Date.now() + 31_000;
      vi.spyOn(Date, 'now').mockReturnValue(later);

      expect(await outcome(button())).toBe('ended');
      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(events('goldenhour:session-expired')).toHaveLength(1);
      const { held: locks } = await navigator.locks.query();
      expect(locks.some((lock) => lock.name.startsWith('goldenhour-spent:'))).toBe(true);
    });

    it('a 429 rotated nothing: the button can be pressed again', async () => {
      refreshFault = (config) => Promise.reject({ response: { status: 429, data: {} }, config });

      expect(await outcome(button())).toBe('failed');
      expect(record()).toBeNull();
      expect(await outcome(button())).toBe('renewed');
    });

    it('a 200 that carries no token is a failure, and nothing is stored from it', async () => {
      refreshFault = (config) => Promise.resolve(answer(config, '<!doctype html>'));

      expect(await outcome(button())).toBe('failed');
      expect(stored()).toEqual([jwt(ALICE, 'live'), 'refresh-a']);
      expect(record()).toBeNull();
    });

    it('the same on a silent renewal ends the session rather than storing it', async () => {
      signIn(EXPIRED_A, 'refresh-a');
      refreshFault = (config) => Promise.resolve(answer(config, '<!doctype html>'));

      await expect(tab1.get('/one')).rejects.toMatchObject({ response: { status: 401 } });
      expect(stored()).toEqual([null, null]);
    });

    it('offline is judged as the request leaves, not after it failed', async () => {
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      refreshFault = () => {
        online.mockReturnValue(false);
        return Promise.reject(new Error('Network Error'));
      };

      expect(await outcome(button())).toBe('failed');
      expect(record()).not.toBeNull();
    });

    it('a record another tab has written meanwhile is left alone', async () => {
      held.set('refresh-a', gate());
      const pressed = outcome(button());
      await vi.waitFor(() => expect(calls(REFRESH_URL)).toHaveLength(1));
      localStorage.setItem(SENDING_KEY, 'another-tabs-record');
      held.get('refresh-a').open();

      expect(await pressed).toBe('renewed');
      expect(record()).toBe('another-tabs-record');
    });

    it('a record another tab has just cleared, still showing here, does not end the session', async () => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('refresh-a'));
      const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      const real = Storage.prototype.getItem;
      let stale = 3;
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function getItem(key) {
        if (key === SENDING_KEY && stale > 0) {
          stale -= 1;
          return hash;
        }
        return real.call(this, key);
      });

      expect(await outcome(button())).toBe('renewed');
      expect(events('goldenhour:session-expired')).toHaveLength(0);
    });
  });

  describe('a second account while the first one’s refresh is pending', () => {
    async function firstPendingThenSecond() {
      held.set('refresh-a', gate());
      held.set('refresh-b', gate());
      const first = tab1.get('/one').then(() => 'sent', (error) => error.response.status);
      // Recording the token takes a hash, which a timer tick does not wait for.
      await vi.waitFor(() => expect(calls(REFRESH_URL)).toHaveLength(1));
      signIn(EXPIRED_B, 'refresh-b');
      const second = tab1.get('/two').then(() => 'sent', () => 'failed');
      await vi.waitFor(() => expect(calls(REFRESH_URL)).toHaveLength(2));
      return { first, second };
    }

    it('gets its own refresh, and does not wait for or fail with the first', async () => {
      const { second } = await firstPendingThenSecond();
      held.get('refresh-b').open();

      expect(await second).toBe('sent');
      expect(calls(REFRESH_URL)).toHaveLength(2);
    });

    it('the first one settling leaves the second’s shared refresh in place', async () => {
      const { first, second } = await firstPendingThenSecond();
      held.get('refresh-a').open();
      expect(await first).toBe(401);
      const third = tab1.get('/three');
      await settleQueue();
      held.get('refresh-b').open();

      await Promise.all([second, third]);
      expect(calls(REFRESH_URL)).toHaveLength(2);
      expect(theft).toBe(0);
    });
  });
});
