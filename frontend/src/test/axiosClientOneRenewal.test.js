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
  let refreshFault;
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

  async function transport(config) {
    const bearer = config.headers.Authorization ?? null;
    sent.push({ url: config.url, bearer, timeout: config.timeout });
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
    if (bearer === null || bearer.endsWith(`${EXPIRED_A}`) || bearer.endsWith(`${EXPIRED_B}`)
        || bearer === 'Bearer opaque-old') {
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
    refreshFault = null;
    useLocks(fakeLockManager());
    tab1 = await newTab();
    tab2 = await newTab();
    signIn(EXPIRED_A, 'refresh-a');
    dispatchSpy = vi.spyOn(window, 'dispatchEvent');
  });

  afterEach(() => {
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
      expect(names).toEqual(['goldenhour-refresh', expect.stringMatching(/^goldenhour-spent:[0-9a-f]{64}$/)]);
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
      await settleQueue();
      return results;
    }

    const statuses = (results) => results.map((r) => r.reason?.response?.status);

    it('another account signed in while a tab waited: it sends nothing and leaves their session alone', async () => {
      const results = bothWaiting();
      await settleQueue();
      signIn(jwt(BOB, 'mine'), 'refresh-b');
      held.get('refresh-a').open();

      expect(statuses(await results)).toEqual([401, 401]);
      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(stored()).toEqual([jwt(BOB, 'mine'), 'refresh-b']);
      expect(calls('/two')).toHaveLength(1);
      expect(events('goldenhour:session-expired')).toHaveLength(0);
    });

    it('signed out while a tab waited: it sends nothing and stores nothing', async () => {
      const results = bothWaiting();
      await settleQueue();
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
      const results = bothWaiting();
      await settleQueue();
      held.get('refresh-a').open();

      expect(statuses(await results)).toEqual([401, 401]);
      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(stored()).toEqual([null, null]);
      expect(events('goldenhour:session-expired')).toHaveLength(1);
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

    it('the same account with a newer token is refreshed and replayed as before', async () => {
      await lateRefusal(EXPIRED_A, jwt(ALICE, 'newer'));

      expect(calls(REFRESH_URL)).toHaveLength(1);
      expect(calls('/write')).toHaveLength(2);
    });
  });

  describe('a second account while the first one’s refresh is pending', () => {
    // Without a LockManager: the shared promise is all that joins them.
    beforeEach(() => {
      delete navigator.locks;
    });

    async function firstPendingThenSecond() {
      held.set('refresh-a', gate());
      held.set('refresh-b', gate());
      const first = tab1.get('/one').then(() => 'sent', (error) => error.response.status);
      await settleQueue();
      signIn(EXPIRED_B, 'refresh-b');
      const second = tab1.get('/two').then(() => 'sent', () => 'failed');
      await settleQueue();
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
