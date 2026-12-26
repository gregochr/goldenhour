/**
 * Renewing a session with its single-use refresh token, one renewal at a time across the browser's
 * tabs. The server reads a second use of a refresh token as theft and ends every session of the
 * account, so the interceptor (`axiosClient.js`) and the expiry banner (`AuthContext.refreshSession`)
 * both renew through {@link renewSession} and nothing else.
 *
 * If the connection drops after the server has rotated and before the answer arrives, the browser may
 * itself send the POST again on a reused connection (seen in Chromium). That second send carries the
 * used token; the server's renewal allowance (`jwt.refresh-renewal-allowance-seconds`) accepts it for a
 * short time while the replacement's refresh token has not been used. This module uses the same
 * allowance once, and only for a token left in flight (a page that went away, or a 5xx that kept the
 * record): see {@link RESEND_WITHIN_MS}. A request that timed out is not resent.
 */
import { logout, reachServer, refreshAccessToken } from './authApi.js';

const TOKEN_KEY = 'goldenhour_token';
const REFRESH_KEY = 'goldenhour_refresh';
const ROLE_KEY = 'goldenhour_role';
const REFRESH_EXPIRES_KEY = 'goldenhour_refresh_expires';
const MUST_CHANGE_KEY = 'goldenhour_must_change';
const USERNAME_KEY = 'goldenhour_username';
const MARKETING_OPT_IN_KEY = 'goldenhour_marketing_opt_in';

/**
 * The hash of a refresh token on its way to the server, so a page that goes away before the answer
 * cannot leave the next one to send it again. Cleared with the session on sign-out and expiry.
 */
export const SENDING_KEY = 'goldenhour_refresh_sending';

/**
 * When the token in {@link SENDING_KEY} was first sent, and whether it has been sent again, as
 * `{hash, at, resent}`. A key of its own: a build that knows nothing of it reads the record as before.
 */
export const SENT_KEY = 'goldenhour_refresh_sent';

/*
 * The server takes a used token again for 60 s after swapping it. A token left in flight is resent at
 * most 30 s after its first send, with 10 s to answer: 40 s together, leaving 20 s for the request to
 * arrive. The server's setting must therefore not be under 40 s. A timed-out request (40 s,
 * `REFRESH_TIMEOUT_MS`) is past that and is not resent. A resending tab holds the lock for 22 s at most
 * (two 2 s catch-ups, the 8 s health check, the 10 s resend), inside {@link LOCK_WAIT_MS}.
 */
const RESEND_WITHIN_MS = 30_000;
const RESEND_TIMEOUT_MS = 10_000;

/** Every storage key of a session, in the order they are removed, on sign-out and on expiry alike. */
export const SESSION_KEYS = [
  TOKEN_KEY, REFRESH_KEY, ROLE_KEY, MUST_CHANGE_KEY, USERNAME_KEY, REFRESH_EXPIRES_KEY, MARKETING_OPT_IN_KEY,
  SENDING_KEY, SENT_KEY,
];

/** Prefix of the Web Lock the tabs signed in to one account queue on to renew. */
const RENEWAL_LOCK = 'goldenhour-refresh';
/**
 * How long a tab queues for that lock: past a holder's health check (8 s), refresh (40 s) and two
 * catch-ups (2 s each) together, so only a suspended holder outlasts it.
 */
const LOCK_WAIT_MS = 60_000;
/** Prefix of the marker locks that say a refresh token has been used; the rest is its SHA-256. */
const SPENT_PREFIX = 'goldenhour-spent:';
/** How long a marker is held: storage reaches another tab in milliseconds. */
const SPENT_MARK_MS = 30_000;
/** How long, and how often, a tab waits for its storage to show what a marker says has happened. */
const CATCH_UP_MS = 2_000;
const CATCH_UP_STEP_MS = 10;

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Ends the session: clears what is stored of it and tells AuthContext, which does the rest. */
export function expireSession() {
  SESSION_KEYS.forEach((key) => localStorage.removeItem(key));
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

/** Whether two different access tokens are readably one account's. */
export function isOtherTokenOfSameAccount(one, other) {
  const account = accountOf(one);
  return one !== other && account !== null && account === accountOf(other);
}

/** Whether both tokens can be read and name different accounts. Unlike a failed match, an unreadable one is no. */
export function isReadablyOtherAccount(one, other) {
  const first = accountOf(one);
  const second = accountOf(other);
  return first !== null && second !== null && first !== second;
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
async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function markerName(refreshToken) {
  return SPENT_PREFIX + await sha256(refreshToken);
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

/** Waits until the condition holds, or for a bounded time by the clock (hidden tabs slow timers). */
async function waitUntil(condition) {
  const deadline = performance.now() + CATCH_UP_MS;
  while (!condition() && performance.now() < deadline) await pause(CATCH_UP_STEP_MS);
}

/**
 * Records that the token is about to be sent. Returns what was recorded, or null if it could not be.
 * Without the time beside it the record is never resent.
 */
async function recordSending(refreshToken) {
  try {
    const record = await sha256(refreshToken);
    // Written first, so storage with room for only one of the two keeps the record.
    localStorage.setItem(SENDING_KEY, record);
    try {
      localStorage.setItem(SENT_KEY, JSON.stringify({ hash: record, at: Date.now() }));
    } catch {
      // No time: see above.
    }
    return record;
  } catch {
    return null;
  }
}

/** Removes a record this tab wrote, unless another has been written over it. */
function clearSending(record) {
  if (record && read(SENDING_KEY) === record) {
    localStorage.removeItem(SENDING_KEY);
    localStorage.removeItem(SENT_KEY);
  }
}

/**
 * The time a recorded token was first sent, if it may be sent once more: the two keys agree, it has not
 * been resent, and the age is from 0 to {@link RESEND_WITHIN_MS} (a clock set back makes it negative).
 * Otherwise null. `Date.now()`, not `appNow()`: a real interval, which Rewind must not move.
 */
function resendableSince(record) {
  try {
    const sent = JSON.parse(localStorage.getItem(SENT_KEY));
    if (sent?.hash !== record || sent.resent) return null;
    const age = Date.now() - sent.at;
    return age >= 0 && age <= RESEND_WITHIN_MS ? sent.at : null;
  } catch {
    return null;
  }
}

/**
 * Whether the stored token was left being sent and may still be sent once more. Asked when the app
 * starts, because a still-valid access token gives nothing else a reason to renew in time.
 */
export async function hasResendableRenewal() {
  const token = read(REFRESH_KEY);
  const record = read(SENDING_KEY);
  if (!token || !globalThis.navigator?.locks || resendableSince(record) === null) return false;
  return record === await sha256(token);
}

/** Uses up the one resend, before it is sent. False if it is not allowed or cannot be written down. */
function takeResend(record) {
  const at = resendableSince(record);
  if (at === null) return false;
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify({ hash: record, at, resent: true }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the stored token was being sent by a page that never handled the answer. Asked while
 * holding the lock, so no live tab is sending it; a record another tab has just cleared may take a
 * moment to show, so it is given that.
 */
async function wasLeftSending(refreshToken) {
  const record = read(SENDING_KEY);
  if (!record) return false;
  try {
    if (record !== await sha256(refreshToken)) return false;
  } catch {
    return false;
  }
  const settled = () => !isStillStored(refreshToken) || read(SENDING_KEY) !== record;
  await waitUntil(settled);
  return !settled();
}

/**
 * Runs a task while holding the renewal lock of the account an access token names (tokens nobody can
 * read share one), so one account's stuck renewal never delays another's. The task is told whether it
 * holds the lock. Without a LockManager (an insecure context, an old browser), or when it refuses the
 * request, the task runs unguarded, as it did before there was one. A lock not granted in time (a
 * suspended tab holds it) resolves to null: the holder may be sending the token.
 */
function withRenewalLock(accessToken, task) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return task(false);
  const name = `${RENEWAL_LOCK}:${accountOf(accessToken) ?? 'unknown'}`;
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), LOCK_WAIT_MS);
  let started = false;
  return locks.request(name, { signal: giveUp.signal }, () => {
    started = true;
    clearTimeout(timer);
    return task(true);
  }).catch((error) => {
    clearTimeout(timer);
    if (started) throw error;
    return giveUp.signal.aborted ? null : task(false);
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
  return {
    tokens: { accessToken, refreshToken, refreshExpiresAt: read(REFRESH_EXPIRES_KEY) },
    expects: refreshToken,
  };
}

/**
 * Stores renewed tokens, and says whether it could. The server has already issued them, so a storage
 * failure (quota, private mode) is not a refusal and the callers go on with the tokens in memory. The
 * used ones are dropped, so this module never sends them later, and this browser signs in again.
 */
function persist(data) {
  try {
    localStorage.setItem(TOKEN_KEY, data.accessToken);
    if (data.refreshToken) localStorage.setItem(REFRESH_KEY, data.refreshToken);
    if (data.refreshExpiresAt) localStorage.setItem(REFRESH_EXPIRES_KEY, data.refreshExpiresAt);
    return true;
  } catch (err) {
    console.warn(`[auth] token refreshed but could not be persisted: ${err?.name ?? err}`);
    try {
      localStorage.removeItem(REFRESH_KEY);
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Storage that refuses removal too leaves nothing to do here.
    }
    return false;
  }
}

/** The server's new tokens for a refresh token; throws when it did not renew. */
async function requestTokens(refreshToken, timeout) {
  const data = await (timeout ? refreshAccessToken(refreshToken, timeout) : refreshAccessToken(refreshToken));
  // A 200 with no token (a proxy's or a portal's page) renewed nothing and must not be stored.
  if (!data?.accessToken) {
    throw Object.assign(new Error('refresh answered without a token'), { response: { status: 200 } });
  }
  return data;
}

/** Ends the session over a token that cannot be sent again, unless it has changed meanwhile. */
async function endOver(refreshToken) {
  if (!isStillStored(refreshToken)) return;
  expireSession();
  await markSpent(refreshToken);
}

/**
 * What is done with a token left as being sent: sent once more if the server's allowance still covers it,
 * else the session ends here. Run under the lock. With `keepUnlessRefused`, only a 4xx answer to the
 * resend ends it: anything else leaves it to the next renewal, which finds the resend used.
 */
async function resendOrEnd(startedWith, { abandoned, keepUnlessRefused }) {
  const record = read(SENDING_KEY);
  if (resendableSince(record) !== null) {
    // A dead network must not use up the resend: this rejects, and the record stays for a later try.
    await reachServer();
    if (abandoned() || !isStillStored(startedWith)) return null;
    if (takeResend(record)) {
      let data;
      try {
        data = await requestTokens(startedWith, RESEND_TIMEOUT_MS);
      } catch (error) {
        const refused = error?.response?.status >= 400 && error.response.status < 500;
        if (!keepUnlessRefused || refused) await endOver(startedWith);
        return null;
      }
      return take(data, startedWith, record, abandoned());
    }
  }
  if (!keepUnlessRefused) await endOver(startedWith);
  return null;
}

/** Sends the refresh token; on failure decides, still under the lock, what may be done with it. */
async function send(refreshToken, record, expireOnFailure) {
  const reachable = globalThis.navigator?.onLine !== false;
  try {
    return await requestTokens(refreshToken);
  } catch (error) {
    // Decided while still holding the lock, so no waiting tab can send the token again first.
    if ((expireOnFailure || error?.code === 'ECONNABORTED') && isStillStored(refreshToken)) {
      expireSession();
      await markSpent(refreshToken);
    } else if (error?.response?.status < 500 || !reachable || !isStillStored(refreshToken)) {
      // No answer, or a 5xx (a proxy's 502 may follow a rotation), leaves the record.
      clearSending(record);
    }
    throw error;
  }
}

/** The renewal itself, run under the lock. Resolves to the tokens and what storage should hold. */
async function renew(startedWith, startedAccess, { expireOnFailure, abandoned, locked, keepUnlessRefused }) {
  if (locked && await isMarkedSpent(startedWith)) {
    await waitUntil(() => !isStillStored(startedWith));
    // Never caught up (the other tab could not store its tokens): end quietly, send nothing.
    if (isStillStored(startedWith)) return null;
  }
  if (locked && await wasLeftSending(startedWith)) {
    return resendOrEnd(startedWith, { abandoned, keepUnlessRefused });
  }
  if (!isStillStored(startedWith)) return adoptStored(read(REFRESH_KEY), startedAccess);

  // The button's failure keeps the session, so prove the server answers before anything is recorded
  // or sent: a dead network must leave nothing behind that would later end the session.
  if (!expireOnFailure) await reachServer();
  // Offline by now (the wait for the lock can be long): a silent renewal that failed would end the session.
  // Only a browser that says so; one that does not know is taken to be online.
  else if (globalThis.navigator?.onLine === false) throw new Error('Offline: the refresh token was not sent');
  const record = locked ? await recordSending(startedWith) : null;
  // Both took a moment: a sign-out meanwhile has revoked the token, and sending it reads as theft.
  if (abandoned() || !isStillStored(startedWith)) {
    clearSending(record);
    return null;
  }
  const data = await send(startedWith, record, expireOnFailure);
  return take(data, startedWith, record, abandoned());
}

/** What is done with an answer, still under the lock. */
async function take(data, startedWith, record, abandoned) {
  if (abandoned || !isStillStored(startedWith)) {
    if (data.refreshToken) void logout(data.refreshToken, data.accessToken).catch(() => {});
    await markSpent(startedWith);
    clearSending(record);
    return null;
  }
  const stored = persist(data);
  await markSpent(startedWith);
  clearSending(record);
  return {
    tokens: {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      refreshExpiresAt: data.refreshExpiresAt,
    },
    expects: stored ? data.refreshToken ?? startedWith : null,
  };
}

/**
 * Renews the session a refresh token belongs to. Holding the lock, it re-reads storage first: if
 * another tab has renewed this account meanwhile, its tokens are returned and the server is not
 * called. A token marked as used is never sent; one left as being sent is resent at most once, within
 * {@link RESEND_WITHIN_MS}, and otherwise ends the session.
 *
 * An answer that arrives after the session changed is never stored and never ends the newer session.
 * Tokens it did issue are revoked through logout (best effort; logout never refreshes or retries).
 *
 * A request with no answer within its timeout ends the session here: the server may have rotated the
 * token, and sending it again would then sign out every device. A resend the browser makes by itself
 * on a dropped connection is out of reach here (see the note at the top of this file).
 *
 * @param {string} startedWith - the stored refresh token the caller read.
 * @param {object} [options]
 * @param {boolean} [options.expireOnFailure] - end the session when the server does not renew it.
 * @param {() => boolean} [options.abandoned] - whether the caller's session has ended since it asked.
 * @param {boolean} [options.keepUnlessRefused] - for a token left in flight, end the session only on a
 *   refusal (the start-up renewal, where the access token may still work).
 * @returns {Promise<?{accessToken: string, refreshToken: ?string, refreshExpiresAt: ?string}>} null
 *   when the session it was started for is over; rejects when the server did not renew it.
 */
export async function renewSession(startedWith,
  { expireOnFailure = false, abandoned = () => false, keepUnlessRefused = false } = {}) {
  const startedAccess = read(TOKEN_KEY);
  const outcome = await withRenewalLock(startedAccess,
    (locked) => renew(startedWith, startedAccess, { expireOnFailure, abandoned, locked, keepUnlessRefused }));
  // Marking and releasing the lock take time: a sign-out or sign-in may have landed since.
  if (!outcome || abandoned() || (outcome.expects && !isStillStored(outcome.expects))) return null;
  return outcome.tokens;
}
