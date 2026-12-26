/**
 * The single-flight refresh seen from the wire: the real client and the real authApi over a fake
 * transport. It pins who shares a refresh, the order of storing and replaying, and what each caller
 * gets back.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const TOKEN_KEY = 'goldenhour_token';
const REFRESH_KEY = 'goldenhour_refresh';
const REFRESH_URL = '/api/auth/refresh';

/** A promise with its resolver, so a test decides when the transport answers. */
function gate() {
  let open;
  const opened = new Promise((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/** Lets every queued interceptor step run. */
const settleQueue = () => new Promise((resolve) => setTimeout(resolve, 0));

const answer = (config, data) => ({ status: 200, data, config, headers: {} });

describe('axiosClient — one refresh, in order', () => {
  let apiClient;
  let log;
  let refused;
  let holds;
  let refreshReply;
  let dispatchSpy;

  const sent = () => log.filter((line) => !line.startsWith('store ') && !line.startsWith('event '));
  const refreshes = () => log.filter((line) => line.startsWith(`post ${REFRESH_URL}`));
  const events = (type) => dispatchSpy.mock.calls.filter(([event]) => event.type === type);
  const signIn = (token = 'old', refresh = 'old-r') => {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(REFRESH_KEY, refresh);
  };

  /** Refuses every bearer but `Bearer new`; a URL in `holds` waits for its gate before answering. */
  async function transport(config) {
    const bearer = config.headers.Authorization ?? 'none';
    if (config.url === REFRESH_URL) {
      log.push(`post ${config.url} ${config.data}`);
      return refreshReply(config);
    }
    log.push(`${config.method} ${config.url} ${bearer}`);
    const hold = holds[config.url];
    delete holds[config.url];
    if (hold) await hold.opened;
    if (bearer === 'Bearer new') return answer(config, { url: config.url });
    const error = { response: { status: 401, data: {} }, config };
    refused.push(error);
    throw error;
  }

  const refreshWith = (data) => (config) => Promise.resolve(answer(config, data));
  const refreshRefused = (config) => Promise.reject({ response: { status: 401, data: {} }, config });

  beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    apiClient = (await import('../api/axiosClient.js')).default;
    apiClient.defaults.adapter = transport;
    log = [];
    refused = [];
    holds = {};
    refreshReply = refreshWith({ accessToken: 'new', refreshToken: 'new-r' });
    signIn();
    dispatchSpy = vi.spyOn(window, 'dispatchEvent');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('three calls refused together share one refresh and are replayed in the order they failed', async () => {
    const results = await Promise.all(['/a', '/b', '/c'].map((url) => apiClient.get(url)));

    expect(results.map((r) => r.data.url)).toEqual(['/a', '/b', '/c']);
    expect(sent()).toEqual([
      'get /a Bearer old', 'get /b Bearer old', 'get /c Bearer old',
      `post ${REFRESH_URL} {"refreshToken":"old-r"}`,
      'get /a Bearer new', 'get /b Bearer new', 'get /c Bearer new',
    ]);
  });

  it('a call refused while the refresh is running waits for it instead of starting another', async () => {
    const running = gate();
    refreshReply = async (config) => {
      await running.opened;
      return answer(config, { accessToken: 'new', refreshToken: 'new-r' });
    };

    const first = apiClient.get('/a');
    await settleQueue();
    const second = apiClient.get('/b');
    await settleQueue();
    expect(sent()).toEqual([
      'get /a Bearer old', `post ${REFRESH_URL} {"refreshToken":"old-r"}`, 'get /b Bearer old',
    ]);
    running.open();

    expect((await first).data.url).toBe('/a');
    expect((await second).data.url).toBe('/b');
    expect(refreshes()).toHaveLength(1);
  });

  it('a call refused after the refresh finished starts a new one with the rotated refresh token', async () => {
    holds['/late'] = gate();
    const late = apiClient.get('/late');
    const release = holds['/late'];
    await apiClient.get('/a');
    release.open();

    expect((await late).data.url).toBe('/late');
    expect(refreshes()).toEqual([
      `post ${REFRESH_URL} {"refreshToken":"old-r"}`,
      `post ${REFRESH_URL} {"refreshToken":"new-r"}`,
    ]);
  });

  it('a refused refresh: every waiter gets its own 401, nothing is replayed, one expiry', async () => {
    refreshReply = refreshRefused;

    const results = await Promise.allSettled(['/a', '/b', '/c'].map((url) => apiClient.get(url)));

    expect(results.map((r) => r.reason)).toEqual(refused);
    results.forEach((r, i) => expect(r.reason).toBe(refused[i]));
    expect(sent()).toHaveLength(4);
    expect(refreshes()).toHaveLength(1);
    expect(events('goldenhour:session-expired')).toHaveLength(1);
    expect(events('goldenhour:token-refreshed')).toHaveLength(0);
  });

  it('a 401 landing after a refused refresh neither refreshes again nor expires again', async () => {
    refreshReply = refreshRefused;
    holds['/late'] = gate();
    const late = apiClient.get('/late');
    const release = holds['/late'];
    await expect(apiClient.get('/a')).rejects.toMatchObject({ response: { status: 401 } });
    release.open();

    await expect(late).rejects.toMatchObject({ config: { url: '/late' } });
    expect(refreshes()).toHaveLength(1);
    expect(events('goldenhour:session-expired')).toHaveLength(1);
  });

  it('after a refused refresh, the next session can refresh again', async () => {
    refreshReply = refreshRefused;
    await expect(apiClient.get('/a')).rejects.toBeDefined();
    signIn('old', 'second-r');
    refreshReply = refreshWith({ accessToken: 'new', refreshToken: 'new-r' });

    const res = await apiClient.get('/b');

    expect(res.data.url).toBe('/b');
    expect(refreshes()).toEqual([
      `post ${REFRESH_URL} {"refreshToken":"old-r"}`,
      `post ${REFRESH_URL} {"refreshToken":"second-r"}`,
    ]);
  });

  it('a replay that is refused again rejects with that second 401, with no second refresh', async () => {
    refreshReply = refreshWith({ accessToken: 'still-bad', refreshToken: 'new-r' });

    const results = await Promise.allSettled(['/a', '/b'].map((url) => apiClient.get(url)));

    expect(refused).toHaveLength(4);
    expect(results[0].reason).toBe(refused[2]);
    expect(results[1].reason).toBe(refused[3]);
    expect(refreshes()).toHaveLength(1);
    expect(sent()).toHaveLength(5);
    expect(events('goldenhour:session-expired')).toHaveLength(0);
  });

  it('stores both tokens, then announces them, then replays', async () => {
    const realSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
      log.push(`store ${key}=${value}`);
      realSetItem.call(this, key, value);
    });
    dispatchSpy.mockImplementation((event) => {
      log.push(`event ${event.type}`);
      return true;
    });

    await apiClient.get('/a');

    expect(log).toEqual([
      'get /a Bearer old',
      `post ${REFRESH_URL} {"refreshToken":"old-r"}`,
      `store ${TOKEN_KEY}=new`,
      `store ${REFRESH_KEY}=new-r`,
      'event goldenhour:token-refreshed',
      'get /a Bearer new',
    ]);
  });

  it('keeps the old refresh token when the refresh answers without one', async () => {
    refreshReply = refreshWith({ accessToken: 'new' });

    await apiClient.get('/a');

    expect(localStorage.getItem(TOKEN_KEY)).toBe('new');
    expect(localStorage.getItem(REFRESH_KEY)).toBe('old-r');
  });

  it('replays a write with its method, body and own headers', async () => {
    const seen = [];
    apiClient.defaults.adapter = (config) => {
      if (config.url !== REFRESH_URL) seen.push([config.method, config.data, config.headers['X-Mine']]);
      return transport(config);
    };

    await apiClient.post('/w', { n: 1 }, { headers: { 'X-Mine': 'yes' } });

    expect(seen).toEqual([['post', '{"n":1}', 'yes'], ['post', '{"n":1}', 'yes']]);
  });

  it.each([
    ['{"code":"X"}', { code: 'X' }],
    ['', ''],
  ])('reads a text error body %s before deciding anything, even on an opted-out call', async (text, read) => {
    apiClient.defaults.adapter = (config) => Promise.reject({ response: { status: 401, data: text }, config });

    await expect(apiClient.get('/a', { skipAuthRefresh: true, responseType: 'text' })).rejects.toMatchObject({ response: { data: read } });
    expect(events('goldenhour:session-expired')).toHaveLength(0);
  });
});
