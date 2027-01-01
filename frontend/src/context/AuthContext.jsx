import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { login as apiLogin, logout as apiLogout, changePassword as apiChangePassword } from '../api/authApi.js';
import {
  hasResendableRenewal, isReadablyOtherAccount, mayBeSameAccount, renewSession, SESSION_KEYS,
} from '../api/sessionRenewal.js';
import { clearSwrCache } from '../utils/swrCache.js';
import { clearForecastDetailCache } from '../api/forecastApi.js';
import { noSessionError, requireSession } from '../utils/sessionAnswer.js';
import { forgetSharedWrites } from '../api/sharedWrites.js';
import { forgetTravelWrites } from '../utils/travelWrites.js';
import { forgetUserRefusals } from '../utils/userRefusals.js';
import { forgetSchedulerRefusals } from '../utils/schedulerRefusals.js';
import { forgetPlaceWrites } from '../utils/placeWrites.js';
import { forgetModelSaves } from '../utils/modelSaves.js';
import { forgetLowCloudBlendSaves } from '../utils/lowCloudBlendSaves.js';
import { forgetRunAnswers } from '../utils/paidRuns.js';

const TOKEN_KEY = 'goldenhour_token';
const REFRESH_KEY = 'goldenhour_refresh';
const ROLE_KEY = 'goldenhour_role';
const MUST_CHANGE_KEY = 'goldenhour_must_change';
const REFRESH_EXPIRES_KEY = 'goldenhour_refresh_expires';
const USERNAME_KEY = 'goldenhour_username';
const MARKETING_OPT_IN_KEY = 'goldenhour_marketing_opt_in';

const AuthContext = createContext(null);

/**
 * Reads a stored value from localStorage, returning null if missing or invalid.
 *
 * @param {string} key - localStorage key.
 * @returns {string|null}
 */
function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Revokes a session the server issued after the reader's own had ended, so its tokens do not stay
 * valid. Best effort, through logout only: posting a revoked token to /refresh would sign out every
 * device.
 *
 * @param {string|undefined} refreshToken - the unwanted session's refresh token, if it has one.
 * @param {string|undefined} accessToken - that session's access token. Sent as the bearer, so a dead
 *   refresh token cannot make the server end the session of whoever is signed in now.
 */
async function revokeUnwantedSession(refreshToken, accessToken) {
  if (!refreshToken) return;
  try {
    await apiLogout(refreshToken, accessToken);
  } catch {
    // Nothing to tell anyone: nothing was stored, and the reader has left the page.
  }
}

/**
 * Writes a freshly issued session to storage.
 *
 * @param {object} data - an auth response.
 * @param {boolean} mustChange - the first-login flag to store with it.
 */
function storeSession(data, mustChange) {
  localStorage.setItem(TOKEN_KEY, data.accessToken);
  localStorage.setItem(REFRESH_KEY, data.refreshToken);
  localStorage.setItem(ROLE_KEY, data.role);
  localStorage.setItem(MUST_CHANGE_KEY, mustChange ? 'true' : 'false');
  if (data.username) localStorage.setItem(USERNAME_KEY, data.username);
  if (data.refreshExpiresAt) localStorage.setItem(REFRESH_EXPIRES_KEY, data.refreshExpiresAt);
  if (data.marketingEmailOptIn != null) localStorage.setItem(MARKETING_OPT_IN_KEY, String(data.marketingEmailOptIn));
}

/** Drops everything cached for the current account, the role-gated popup detail included. */
function clearAccountCaches() {
  clearSwrCache();
  clearForecastDetailCache();
  forgetSharedWrites();
  forgetTravelWrites();
  forgetUserRefusals();
  forgetSchedulerRefusals();
  forgetPlaceWrites();
  forgetModelSaves();
  forgetLowCloudBlendSaves();
  forgetRunAnswers();
}

/**
 * Holds the session in React state, seeded from storage.
 *
 * @returns {object} the state, its setters, {@code applySession} and {@code dropSession}.
 */
function useSessionState() {
  const [token, setToken] = useState(() => readStorage(TOKEN_KEY));
  const [refreshToken, setRefreshToken] = useState(() => readStorage(REFRESH_KEY));
  const [role, setRole] = useState(() => readStorage(ROLE_KEY));
  const [username, setUsername] = useState(() => readStorage(USERNAME_KEY));
  const [mustChangePassword, setMustChangePassword] = useState(
    () => readStorage(MUST_CHANGE_KEY) === 'true'
  );
  const [refreshExpiresAt, setRefreshExpiresAt] = useState(() => readStorage(REFRESH_EXPIRES_KEY));
  const [marketingEmailOptIn, setMarketingEmailOptIn] = useState(
    () => readStorage(MARKETING_OPT_IN_KEY) !== 'false'
  );
  const [sessionExpired, setSessionExpired] = useState(false);
  // True from the moment a new account's password is set until the registration flow's last step
  // ends. In memory on purpose — a reload mid-flow lands the reader in the app, which is where the
  // masthead's postcode nudge picks them up. `AuthGate` reads it from R4b onward (login-registration
  // plan §2 #2).
  const [registrationPending, setRegistrationPending] = useState(false);
  // True once the reader has said "not now" to the postcode prompt in this page session — by
  // skipping the registration `HOME` step, or by pressing the overlay's Not now. The overlay's mount
  // condition reads it so a dismissal whose PUT FAILED cannot bring the prompt back over the
  // Welcome or the app (the server flag stays due; the retry is the reader's next page load, the
  // safe direction). In memory like `registrationPending`, and for the same reason: a second account
  // on this browser must never inherit it (login-registration plan §2 #2, §5 #3).
  const [postcodePromptSuppressed, setPostcodePromptSuppressed] = useState(false);

  /** Takes on a freshly issued session, which also ends any expired-session state. */
  const applySession = useCallback((data, mustChange) => {
    setToken(data.accessToken);
    setRefreshToken(data.refreshToken);
    setRole(data.role);
    if (data.username) setUsername(data.username);
    setMustChangePassword(mustChange);
    if (data.refreshExpiresAt) setRefreshExpiresAt(data.refreshExpiresAt);
    if (data.marketingEmailOptIn != null) setMarketingEmailOptIn(data.marketingEmailOptIn);
    setSessionExpired(false);
  }, []);

  /** Forgets the session held in memory, on sign-out and on expiry. */
  const dropSession = useCallback(() => {
    setToken(null);
    setRefreshToken(null);
    setRole(null);
    setUsername(null);
    setMustChangePassword(false);
    setRefreshExpiresAt(null);
    setMarketingEmailOptIn(true);
    setRegistrationPending(false);
    setPostcodePromptSuppressed(false);
  }, []);

  const sessionDaysRemaining = useMemo(() => {
    if (!refreshExpiresAt) return null;
    // Coarse days-until-expiry snapshot, recomputed whenever the expiry changes
    // (login/refresh). Reading the current time here is intentional.
    // eslint-disable-next-line react-hooks/purity
    const diff = new Date(refreshExpiresAt) - Date.now();
    if (diff <= 0) return 0;
    return Math.round(diff / (1000 * 60 * 60 * 24));
  }, [refreshExpiresAt]);

  return {
    token, setToken,
    refreshToken, setRefreshToken,
    role,
    username,
    mustChangePassword, setMustChangePassword,
    setRefreshExpiresAt,
    sessionDaysRemaining,
    marketingEmailOptIn,
    sessionExpired, setSessionExpired,
    registrationPending, setRegistrationPending,
    postcodePromptSuppressed, setPostcodePromptSuppressed,
    applySession,
    dropSession,
  };
}

/**
 * The actions that sign in, sign out and renew, each with a stable identity.
 *
 * @param {object} session - what {@link useSessionState} returns.
 * @param {{current: number}} endedSessionsRef - counts the sessions ended here.
 * @returns {object} the context's callbacks.
 */
function useAuthActions(session, endedSessionsRef) {
  const {
    applySession, dropSession, setToken, setRefreshToken, setRefreshExpiresAt, setMustChangePassword,
    setRegistrationPending, setPostcodePromptSuppressed,
  } = session;

  // login, signInWithTokens and completeRegistration need no such check: each follows a fresh credential
  // or a one-time link, and none of those pages offers sign-out while its request is pending.
  const login = useCallback(async (username, password, turnstileToken) => {
    const data = await apiLogin(username, password, turnstileToken);
    requireSession(data);
    const mustChange = data.passwordChangeRequired ?? false;
    storeSession(data, mustChange);
    applySession(data, mustChange);
  }, [applySession]);

  const logout = useCallback(async () => {
    endedSessionsRef.current += 1;
    // Capture the refresh token, then clear storage and in-memory tokens BEFORE the API call. The server
    // bumps the credential version on logout, so a 401 in the window would otherwise make the axios
    // interceptor post /refresh with the just-revoked token, which reads as theft and revokes every
    // device's family.
    const storedRefresh = readStorage(REFRESH_KEY);
    SESSION_KEYS.forEach((key) => localStorage.removeItem(key));
    clearAccountCaches(); // so the next account never sees this one's data
    dropSession();
    try {
      if (storedRefresh) {
        await apiLogout(storedRefresh);
      }
    } catch {
      // Ignore errors on logout: the session is already cleared locally
    }
  }, [dropSession, endedSessionsRef]);

  /**
   * Stores a freshly issued session (the auth response of set-password and reset-password) and
   * signs the reader in on it. The registration flag is NOT touched: {@link completeRegistration}
   * adds it, and the reset page, which is not registration, calls this alone.
   */
  const signInWithTokens = useCallback((data) => {
    requireSession(data);
    // A reset link can be opened on a browser signed in as someone else; the next account must not
    // see the previous one's instant-paint data. The same account (a password change) keeps its cache.
    const previousUsername = readStorage(USERNAME_KEY);
    if (previousUsername && previousUsername !== data.username) clearAccountCaches();
    storeSession(data, false);
    applySession(data, false);
  }, [applySession]);

  const changePassword = useCallback(async (currentPassword, newPassword, turnstileToken) => {
    const endedBefore = endedSessionsRef.current;
    const data = await apiChangePassword(currentPassword, newPassword, turnstileToken);
    if (endedSessionsRef.current !== endedBefore) {
      void revokeUnwantedSession(data?.refreshToken, data?.accessToken);
      return;
    }
    // A 200 that is neither a session nor the server's message (an empty body, a proxy's page) changed nothing.
    if (!data?.accessToken && !data?.message) throw noSessionError();
    localStorage.removeItem(MUST_CHANGE_KEY);
    setMustChangePassword(false);
    // From R3c the server revokes every refresh token on a change and answers with a fresh session
    // for this device; until then the answer is `{message}` and nothing is stored.
    if (data?.accessToken) signInWithTokens(data);
  }, [signInWithTokens, setMustChangePassword, endedSessionsRef]);

  const completeRegistration = useCallback((data) => {
    signInWithTokens(data);
    setRegistrationPending(true);
  }, [signInWithTokens, setRegistrationPending]);

  const finishRegistration = useCallback(() => {
    setRegistrationPending(false);
  }, [setRegistrationPending]);

  const suppressPostcodePrompt = useCallback(() => {
    setPostcodePromptSuppressed(true);
  }, [setPostcodePromptSuppressed]);

  const refreshSession = useCallback(async ({ keepUnlessRefused = false } = {}) => {
    const stored = readStorage(REFRESH_KEY);
    if (!stored) return;
    const endedBefore = endedSessionsRef.current;
    const data = await renewSession(stored,
      { abandoned: () => endedSessionsRef.current !== endedBefore, keepUnlessRefused });
    if (!data) return;
    if (data.refreshExpiresAt) setRefreshExpiresAt(data.refreshExpiresAt);
    // From storage: empty if the new tokens could not be written, which signs this browser out.
    setToken(readStorage(TOKEN_KEY));
    setRefreshToken(readStorage(REFRESH_KEY));
  }, [setToken, setRefreshToken, setRefreshExpiresAt, endedSessionsRef]);

  return {
    login, logout, changePassword, signInWithTokens, completeRegistration, finishRegistration,
    suppressPostcodePrompt, refreshSession,
  };
}

/**
 * Listens for what the axios interceptor raises on {@code window}.
 *
 * @param {object} session - what {@link useSessionState} returns.
 * @param {{current: number}} endedSessionsRef - counts the sessions ended here.
 */
function useSessionEvents(session, endedSessionsRef) {
  const {
    token, setToken, setRefreshToken, setRefreshExpiresAt, setMustChangePassword, setSessionExpired, dropSession,
  } = session;

  // Read by listeners that subscribe once.
  const tokenRef = useRef(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  // Keep in-memory auth state in sync when the axios interceptor silently refreshes
  // the access token (it writes localStorage only). Without this, long-lived consumers
  // keyed on `token` — notably the health status SSE stream — stay bound to the expired
  // token and surface a persistent "service unavailable" banner until a full page reload.
  useEffect(() => {
    const handleRefreshed = () => {
      setToken(readStorage(TOKEN_KEY));
      setRefreshToken(readStorage(REFRESH_KEY));
      setRefreshExpiresAt(readStorage(REFRESH_EXPIRES_KEY)); // so the expiry warning goes away
    };
    window.addEventListener('goldenhour:token-refreshed', handleRefreshed);
    return () => window.removeEventListener('goldenhour:token-refreshed', handleRefreshed);
  }, [setToken, setRefreshToken, setRefreshExpiresAt]);

  // The server enforces the first-login password change (403 PASSWORD_CHANGE_REQUIRED on every other
  // call). If this client's flag is stale (the account was flagged after sign-in, say by an admin's
  // temporary password on a live session), the interceptor raises this event and the app routes to the
  // change-password page instead of leaving every screen in an error state.
  useEffect(() => {
    const handlePasswordChangeRequired = () => {
      try {
        localStorage.setItem(MUST_CHANGE_KEY, 'true');
      } catch {
        // Storage unusable: the in-memory flag below still routes this session.
      }
      setMustChangePassword(true);
    };
    window.addEventListener('goldenhour:password-change-required', handlePasswordChangeRequired);
    return () => window.removeEventListener('goldenhour:password-change-required', handlePasswordChangeRequired);
  }, [setMustChangePassword]);

  // Listen for session-expired events from the axios interceptor
  useEffect(() => {
    const handleExpired = () => {
      endedSessionsRef.current += 1;
      clearAccountCaches(); // session-expiry is the most common session-end path, so not just on logout
      dropSession();
      setSessionExpired(true);
    };
    // Another tab wrote to storage. A sign-in there as somebody else ends this tab, leaving that session
    // alone: this tab would otherwise read and write as them. A renewal there moves the expiry this tab's
    // warning counts from, taken only while storage holds this account's token.
    const handleStorage = (event) => {
      const held = tokenRef.current;
      const stored = readStorage(TOKEN_KEY);
      if (event.key === TOKEN_KEY && isReadablyOtherAccount(held, stored)) handleExpired();
      if (event.key !== REFRESH_EXPIRES_KEY) return;
      const expiresAt = readStorage(REFRESH_EXPIRES_KEY);
      if (held && stored && expiresAt && mayBeSameAccount(held, stored)) setRefreshExpiresAt(expiresAt);
    };
    // The interceptor saw a request refused with nothing left in storage (never with a newer session
    // there): another tab ended the session. It ends here too, if this tab still shows a reader.
    const handleGone = () => {
      if (tokenRef.current) handleExpired();
    };
    window.addEventListener('goldenhour:session-expired', handleExpired);
    window.addEventListener('goldenhour:session-gone', handleGone);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('goldenhour:session-expired', handleExpired);
      window.removeEventListener('goldenhour:session-gone', handleGone);
      window.removeEventListener('storage', handleStorage);
    };
  }, [dropSession, setSessionExpired, setRefreshExpiresAt, endedSessionsRef]);
}

/**
 * Provides authentication state and actions to the component tree.
 *
 * @param {object} props
 * @param {React.ReactNode} props.children
 */
export function AuthProvider({ children }) {
  const session = useSessionState();
  // Counts the sessions ended here, by sign-out or expiry. An answer to a request made before the
  // count moved belongs to an ended session, so it is never stored.
  const endedSessionsRef = useRef(0);
  const {
    login, logout, changePassword, signInWithTokens, completeRegistration, finishRegistration,
    suppressPostcodePrompt, refreshSession,
  } = useAuthActions(session, endedSessionsRef);
  useSessionEvents(session, endedSessionsRef);
  // A page that went away mid-renewal is finished now, while the server still allows it. Never awaited.
  useEffect(() => {
    void hasResendableRenewal().then((left) => (left ? refreshSession({ keepUnlessRefused: true }) : null)).catch(() => {});
  }, [refreshSession]);

  const {
    token, refreshToken, role, username, mustChangePassword, sessionDaysRemaining, marketingEmailOptIn,
    sessionExpired, registrationPending, postcodePromptSuppressed,
  } = session;
  const value = useMemo(() => ({
    token,
    refreshToken,
    role,
    username,
    mustChangePassword,
    sessionDaysRemaining,
    marketingEmailOptIn,
    sessionExpired,
    registrationPending,
    postcodePromptSuppressed,
    login,
    logout,
    changePassword,
    signInWithTokens,
    completeRegistration,
    finishRegistration,
    suppressPostcodePrompt,
    refreshSession,
    isAdmin: role === 'ADMIN',
  }), [token, refreshToken, role, username, mustChangePassword, sessionDaysRemaining, marketingEmailOptIn, sessionExpired, registrationPending, postcodePromptSuppressed, login, logout, changePassword, signInWithTokens, completeRegistration, finishRegistration, suppressPostcodePrompt, refreshSession]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

AuthProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

/**
 * Hook to access authentication state and actions.
 *
 * @returns {{ token: string|null, role: string|null, mustChangePassword: boolean,
 *             login: Function, logout: Function, changePassword: Function, isAdmin: boolean }}
 */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
