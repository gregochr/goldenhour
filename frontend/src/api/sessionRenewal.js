/**
 * Renewing a session with its single-use refresh token, one renewal at a time across the browser's
 * tabs. The server reads a second use of a refresh token as theft and ends every session of the
 * account, so the interceptor (`axiosClient.js`) and the expiry banner (`AuthContext.refreshSession`)
 * both renew through {@link renewSession} and nothing else.
 */
import { logout, refreshAccessToken } from './authApi.js';

const TOKEN_KEY = 'goldenhour_token';
const REFRESH_KEY = 'goldenhour_refresh';
const ROLE_KEY = 'goldenhour_role';
const REFRESH_EXPIRES_KEY = 'goldenhour_refresh_expires';

/** The Web Lock every tab of this origin queues on to renew. */
const RENEWAL_LOCK = 'goldenhour-refresh';
/** Prefix of the marker locks that say a refresh token has been used; the rest is its SHA-256. */
const SPENT_PREFIX = 'goldenhour-spent:';
/** How long a marker is held: storage reaches another tab in milliseconds. */
const SPENT_MARK_MS = 30_000;
/** How long, and how often, a tab waits for its storage to show what a marker says has happened. */
const CATCH_UP_MS = 2_000;
const CATCH_UP_STEP_MS = 10;

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Ends the session: clears the stored credentials and tells AuthContext, which does the rest. The
 * stored username is deliberately kept (it pre-fills the sign-in form).
 */
export function expireSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(ROLE_KEY);
  window.dispatchEvent(new Event('goldenhour:session-expired'));
}

/** A stored value, null when there is none, or undefined when storage cannot be read. */
function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return undefined;
  }
}

/**
 * The account (`uid` claim, `JwtService.CLAIM_USER_ID`) an access token was issued to, or null when
 * the token cannot be read. Not a verification: the server does that.
 */
function accountOf(accessToken) {
  try {
    const payload = accessToken.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    const { uid } = JSON.parse(atob(payload));
    return Number.isInteger(uid) ? uid : null;
  } catch {
    return null;
  }
}

/**
 * Whether a request sent with one access token may be renewed and replayed under another. Identical
 * tokens may; otherwise their accounts must agree. A token that cannot be read (none of the server's)
 * agrees only with another such, so a readable one is never matched by a missing or broken one, and a
 * change to the claim would leave renewal working rather than refuse every one.
 */
export function mayBeSameAccount(one, other) {
  return one === other || accountOf(one) === accountOf(other);
}

/**
 * Whether storage still holds the refresh token a renewal was started with. It is single use, so any
 * other value (or none) means this tab or another has since signed out or in. Storage that cannot be
 * read cannot show that the session changed, so it counts as unchanged.
 */
function isStillStored(refreshToken) {
  const current = read(REFRESH_KEY);
  return current === undefined || current === refreshToken;
}

/*
 * The lock alone is not enough. A browser carries localStorage to another tab separately from the
 * lock, so the tab granted the lock next can still read the old value for a few milliseconds
 * (measured in Chromium: about one time in eight). The lock manager is ordered across tabs, so it
 * also carries the news: before releasing, the holder takes a marker lock named for the used token.
 */
async function markerName(refreshToken) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(refreshToken));
  return SPENT_PREFIX + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Holds the marker for a used token; resolves once it is held. Best effort. */
async function markSpent(refreshToken) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return;
  try {
    const name = await markerName(refreshToken);
    await new Promise((held) => {
      void locks.request(name, { mode: 'shared' }, () => {
        held();
        return pause(SPENT_MARK_MS);
      }).catch(held);
    });
  } catch {
    // No marker: the other tabs fall back to what their storage says.
  }
}

/** Whether a tab of this origin has marked the token as used. */
async function isMarkedSpent(refreshToken) {
  const locks = globalThis.navigator?.locks;
  try {
    const { held } = await locks.query();
    if (!held.some((lock) => lock.name.startsWith(SPENT_PREFIX))) return false;
    const name = await markerName(refreshToken);
    return held.some((lock) => lock.name === name);
  } catch {
    return false;
  }
}

/** Waits, within a bound, until storage no longer shows a token known to be used. */
async function catchUp(refreshToken) {
  for (let waited = 0; waited < CATCH_UP_MS && isStillStored(refreshToken); waited += CATCH_UP_STEP_MS) {
    await pause(CATCH_UP_STEP_MS);
  }
}

/**
 * Runs a task while holding the renewal lock. Without a LockManager (an insecure context, an old
 * browser), or when it refuses the request, the task runs unguarded, as it did before there was one.
 */
function withRenewalLock(task) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return task();
  let started = false;
  return locks.request(RENEWAL_LOCK, () => {
    started = true;
    return task();
  }).catch((error) => {
    if (started) throw error;
    return task();
  });
}

/**
 * What a caller gets when the refresh token it started with is no longer stored: the newer tokens of
 * the same account, or null when the session is over or is somebody else's.
 */
function adoptStored(refreshToken, startedAccess) {
  const accessToken = read(TOKEN_KEY);
  // Stricter than a replay: tokens nobody can read do not show the two sessions are one account's.
  const account = accountOf(startedAccess);
  if (!refreshToken || !accessToken || account === null || account !== accountOf(accessToken)) return null;
  return { accessToken, refreshToken, refreshExpiresAt: read(REFRESH_EXPIRES_KEY) };
}

/**
 * Stores renewed tokens. Guarded: the server has already issued them, so a storage failure (quota,
 * private mode) is not a refusal, and the callers go on with the tokens held in memory.
 */
function persist(data) {
  try {
    localStorage.setItem(TOKEN_KEY, data.accessToken);
    if (data.refreshToken) localStorage.setItem(REFRESH_KEY, data.refreshToken);
    if (data.refreshExpiresAt) localStorage.setItem(REFRESH_EXPIRES_KEY, data.refreshExpiresAt);
  } catch (err) {
    console.warn(`[auth] token refreshed but could not be persisted: ${err?.name ?? err}`);
  }
}

/**
 * Renews the session a refresh token belongs to. Holding the lock, it re-reads storage first: if
 * another tab has renewed this account meanwhile, its tokens are returned and the server is not
 * called. A token marked as used is never sent, even if storage still shows it.
 *
 * An answer that arrives after the session changed is never stored and never ends the newer session.
 * Tokens it did issue are revoked through logout (best effort; logout never refreshes or retries).
 *
 * A request with no answer within its timeout ends the session here: the server may have rotated the
 * token, and sending it again would then sign out every device.
 *
 * @param {string} startedWith - the stored refresh token the caller read.
 * @param {object} [options]
 * @param {boolean} [options.expireOnFailure] - end the session when the server does not renew it.
 * @param {() => boolean} [options.abandoned] - whether the caller's session has ended since it asked.
 * @returns {Promise<?{accessToken: string, refreshToken: ?string, refreshExpiresAt: ?string}>} null
 *   when the session it was started for is over; rejects when the server did not renew it.
 */
export function renewSession(startedWith, { expireOnFailure = false, abandoned = () => false } = {}) {
  const startedAccess = read(TOKEN_KEY);
  return withRenewalLock(async () => {
    if (await isMarkedSpent(startedWith)) {
      await catchUp(startedWith);
      // Never caught up (the other tab could not store its tokens): end quietly, send nothing.
      if (isStillStored(startedWith)) return null;
    }
    if (!isStillStored(startedWith)) {
      return abandoned() ? null : adoptStored(read(REFRESH_KEY), startedAccess);
    }
    let data;
    try {
      data = await refreshAccessToken(startedWith);
    } catch (error) {
      // Decided while still holding the lock, so no waiting tab can send the token again first.
      if ((expireOnFailure || error?.code === 'ECONNABORTED') && isStillStored(startedWith)) {
        expireSession();
        await markSpent(startedWith);
      }
      throw error;
    }
    if (abandoned() || !isStillStored(startedWith)) {
      if (data.refreshToken) void logout(data.refreshToken, data.accessToken).catch(() => {});
      await markSpent(startedWith);
      return null;
    }
    persist(data);
    await markSpent(startedWith);
    return {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      refreshExpiresAt: data.refreshExpiresAt,
    };
  });
}
