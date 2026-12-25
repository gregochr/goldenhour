/**
 * A silent refresh that answers after its session has changed: the reader signed out, somebody else
 * signed in, or another tab got there first. The real client and the real authApi over a fake
 * transport, with the refresh answer held until the test has changed the session.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const TOKEN_KEY = 'goldenhour_token';
const REFRESH_KEY = 'goldenhour_refresh';
const ROLE_KEY = 'goldenhour_role';
const REFRESH_URL = '/api/auth/refresh';
const LOGOUT_URL = '/api/auth/logout';

/** A promise with its resolver, so a test decides when the transport answers. */
function gate() {
  let open;
  const opened = new Promise((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

const settleQueue = () => new Promise((resolve) => setTimeout(resolve, 0));
const answer = (config, data) => ({ status: 200, data, config, headers: {} });
const refusal = (config) => ({ response: { status: 401, data: {} }, config });

describe('axiosClient — a refresh that answers after the session changed', () => {
  let apiClient;
  let sent;
  let refreshGate;
  let refreshOutcome;
  let logoutOutcome;
  let dispatchSpy;

  const events = (type) => dispatchSpy.mock.calls.filter(([event]) => event.type === type);
  const calls = (url) => sent.filter((call) => call.url === url);
  const storedSession = () => [
    localStorage.getItem(TOKEN_KEY),
    localStorage.getItem(REFRESH_KEY),
    localStorage.getItem(ROLE_KEY),
  ];

  function signIn(access, refresh, role) {
    localStorage.setItem(TOKEN_KEY, access);
    localStorage.setItem(REFRESH_KEY, refresh);
    localStorage.setItem(ROLE_KEY, role);
  }

  /** What AuthContext.logout does to storage before it calls the server. */
  function signOut() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(ROLE_KEY);
  }

  /** Refuses the expired `a-old` bearer; holds `/refresh` until `refreshGate` opens. */
  async function transport(config) {
    const bearer = config.headers.Authorization ?? null;
    sent.push({ url: config.url, bearer, body: config.data ? JSON.parse(config.data) : null });
    if (config.url === REFRESH_URL) {
      await refreshGate.opened;
      return refreshOutcome(config);
    }
    if (config.url === LOGOUT_URL) return logoutOutcome(config);
    if (bearer === 'Bearer a-old') throw refusal(config);
    return answer(config, {});
  }

  const refreshGranted = (config) => answer(config, { accessToken: 'a-new', refreshToken: 'a-r2' });
  const refreshRefused = (config) => Promise.reject(refusal(config));

  /** Two calls refused together, left waiting on the held refresh. */
  async function startRefreshWithTwoWaiting(client = apiClient) {
    // Boxed: an async function that returned the promise itself would wait for it to settle.
    const waiting = { done: Promise.allSettled([client.get('/one'), client.get('/two')]) };
    await settleQueue();
    return waiting;
  }

  /** Each waiter got its own 401 and was sent once, so nothing was replayed. */
  async function expectFailedUnreplayed(waiting) {
    const results = await waiting.done;
    expect(results.map((r) => r.reason?.response?.status)).toEqual([401, 401]);
    expect(calls('/one')).toHaveLength(1);
    expect(calls('/two')).toHaveLength(1);
    expect(calls(REFRESH_URL)).toHaveLength(1);
  }

  async function newTab() {
    vi.resetModules();
    const client = (await import('../api/axiosClient.js')).default;
    client.defaults.adapter = transport;
    return client;
  }

  beforeEach(async () => {
    localStorage.clear();
    sent = [];
    refreshGate = gate();
    refreshOutcome = refreshGranted;
    logoutOutcome = (config) => answer(config, {});
    apiClient = await newTab();
    signIn('a-old', 'a-r1', 'PRO_USER');
    dispatchSpy = vi.spyOn(window, 'dispatchEvent');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('signed out meanwhile: the late tokens are not stored, and are revoked', async () => {
    const waiting = await startRefreshWithTwoWaiting();
    signOut();
    refreshGate.open();

    await expectFailedUnreplayed(waiting);
    await settleQueue();
    expect(storedSession()).toEqual([null, null, null]);
    expect(events('goldenhour:token-refreshed')).toHaveLength(0);
    expect(events('goldenhour:session-expired')).toHaveLength(0);
    expect(calls(LOGOUT_URL)).toEqual([
      { url: LOGOUT_URL, bearer: 'Bearer a-new', body: { refreshToken: 'a-r2' } },
    ]);
  });

  it('signed out meanwhile and then refused: the sign-out is not reported as an expiry', async () => {
    refreshOutcome = refreshRefused;
    const waiting = await startRefreshWithTwoWaiting();
    signOut();
    refreshGate.open();

    await expectFailedUnreplayed(waiting);
    expect(events('goldenhour:session-expired')).toHaveLength(0);
    expect(calls(LOGOUT_URL)).toHaveLength(0);
  });

  it('someone else signed in meanwhile: their tokens stay and the old calls are not sent as them', async () => {
    const waiting = await startRefreshWithTwoWaiting();
    signOut();
    signIn('b-access', 'b-r1', 'LITE_USER');
    refreshGate.open();

    await expectFailedUnreplayed(waiting);
    await settleQueue();
    expect(storedSession()).toEqual(['b-access', 'b-r1', 'LITE_USER']);
    expect(events('goldenhour:token-refreshed')).toHaveLength(0);
    // The revoke names only the old session, in the body and in the bearer.
    expect(calls(LOGOUT_URL)).toEqual([
      { url: LOGOUT_URL, bearer: 'Bearer a-new', body: { refreshToken: 'a-r2' } },
    ]);
    await apiClient.get('/three');
    expect(calls('/three')[0].bearer).toBe('Bearer b-access');
  });

  it('someone else signed in meanwhile and the late refresh is refused: their session survives', async () => {
    refreshOutcome = refreshRefused;
    const waiting = await startRefreshWithTwoWaiting();
    signOut();
    signIn('b-access', 'b-r1', 'LITE_USER');
    refreshGate.open();

    await expectFailedUnreplayed(waiting);
    expect(storedSession()).toEqual(['b-access', 'b-r1', 'LITE_USER']);
    expect(events('goldenhour:session-expired')).toHaveLength(0);
    expect(calls(LOGOUT_URL)).toHaveLength(0);
  });

  it.each([
    ['refused', (config) => Promise.reject(refusal(config))],
    ['unreachable', () => Promise.reject(new Error('Network Error'))],
  ])('a revoke that is %s is swallowed, with no refresh and nothing ended', async (_how, outcome) => {
    logoutOutcome = outcome;
    const waiting = await startRefreshWithTwoWaiting();
    signOut();
    signIn('b-access', 'b-r1', 'LITE_USER');
    refreshGate.open();

    await expectFailedUnreplayed(waiting);
    await settleQueue();
    expect(calls(LOGOUT_URL)).toHaveLength(1);
    expect(storedSession()).toEqual(['b-access', 'b-r1', 'LITE_USER']);
    expect(events('goldenhour:session-expired')).toHaveLength(0);
  });

  it('waiting calls fail without waiting for the revoke to be answered', async () => {
    logoutOutcome = () => new Promise(() => {});
    const waiting = await startRefreshWithTwoWaiting();
    signOut();
    refreshGate.open();

    await expectFailedUnreplayed(waiting);
    expect(calls(LOGOUT_URL)).toHaveLength(1);
  });

  // Only what this client does: the real server treats a reused token as theft and ends the family.
  it('two tabs: the tab whose refresh is refused does not clear what the other tab stored', async () => {
    const otherTab = await newTab();
    const spent = new Set();
    const rotateOnce = (config) => {
      const { refreshToken } = JSON.parse(config.data);
      if (spent.has(refreshToken)) return refreshRefused(config);
      spent.add(refreshToken);
      return refreshGranted(config);
    };
    const winnerGate = gate();
    const loserGate = gate();
    refreshGate = winnerGate;
    refreshOutcome = rotateOnce;
    const winner = otherTab.get('/winner');
    await settleQueue();
    refreshGate = loserGate;
    const waiting = await startRefreshWithTwoWaiting();

    winnerGate.open();
    await winner;
    loserGate.open();

    expect((await waiting.done).map((r) => r.reason?.response?.status)).toEqual([401, 401]);
    expect(calls(REFRESH_URL)).toHaveLength(2);
    expect(calls(LOGOUT_URL)).toHaveLength(0);
    expect(storedSession()).toEqual(['a-new', 'a-r2', 'PRO_USER']);
    expect(events('goldenhour:session-expired')).toHaveLength(0);
    await apiClient.get('/next');
    expect(calls('/next')[0].bearer).toBe('Bearer a-new');
  });

  describe('storage that cannot be read when the answer arrives', () => {
    const breakReads = () => vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    it('a granted refresh still replays the waiting calls with the new token', async () => {
      const waiting = await startRefreshWithTwoWaiting();
      breakReads();
      refreshGate.open();

      expect((await waiting.done).map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
      expect(calls('/one').map((c) => c.bearer)).toEqual(['Bearer a-old', 'Bearer a-new']);
      expect(calls(LOGOUT_URL)).toHaveLength(0);
    });

    it('a refused refresh still ends the session, and each call gets its 401', async () => {
      refreshOutcome = refreshRefused;
      const waiting = await startRefreshWithTwoWaiting();
      breakReads();
      refreshGate.open();

      await expectFailedUnreplayed(waiting);
      expect(events('goldenhour:session-expired')).toHaveLength(1);
    });
  });
});
