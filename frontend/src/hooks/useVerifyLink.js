import { useCallback, useEffect, useRef, useState } from 'react';
import { verifyEmail } from '../api/authApi.js';
import { STEPS } from '../utils/registerSteps.js';

/**
 * Verifies the emailed link as soon as the registration page has one.
 *
 * @param {object} page the page's {@code verifyToken} and its raw setters {@code setStep},
 *   {@code setError} and {@code setLoading}. Pass the setters themselves: anything made during a render
 *   would verify the link again on every render. {@code savingRef} is true while the password save is in flight:
 *   a password step shown again then keeps its button busy.
 * @returns {{setupToken: ?string, verifiedUsername: ?string}} what the password step needs
 */
export default function useVerifyLink({
  verifyToken, setStep, setError, setLoading, savingRef,
}) {
  // The ROTATED setup token returned by verify, not the emailed link and not the user id, identifies the
  // account when the password is set. React state only: never storage, never the URL.
  const [setupToken, setSetupToken] = useState(null);
  // The verified account's name, for a password manager to file the new password under. Null from a server that
  // does not send it.
  const [verifiedUsername, setVerifiedUsername] = useState(null);
  // Every link that has verified, with what came back. A link can be spent only once, so one pasted again is
  // shown from here, and a second send of it (StrictMode fires the effect twice in dev) that is refused as
  // "already used" is not news.
  const verifiedRef = useRef(new Map());
  // The link the page is asking about now: null once it is taken away or the page is gone.
  const latestRef = useRef(null);

  const showPasswordStep = useCallback((data) => {
    setSetupToken(data?.setupToken ?? null);
    setVerifiedUsername(data?.username ?? null);
    setError('');
    setStep(STEPS.SET_PASSWORD);
    // A save still in flight gets its busy button back.
    setLoading(savingRef?.current === true);
  }, [setStep, setError, setLoading, savingRef]);

  // Auto-verify when verifyToken is provided
  const handleVerify = useCallback(async (token) => {
    latestRef.current = token;
    if (verifiedRef.current.has(token)) {
      showPasswordStep(verifiedRef.current.get(token));
      return;
    }
    setStep(STEPS.VERIFY);
    setLoading(true);
    setError('');
    try {
      const data = await verifyEmail(token);
      // Kept even when overtaken: the server has spent the link, so this is the only copy of the answer.
      verifiedRef.current.set(token, data);
      if (latestRef.current === token) showPasswordStep(data);
    } catch (err) {
      if (latestRef.current !== token || verifiedRef.current.has(token)) return;
      setError(err?.response?.data?.error ?? 'Verification failed. The link may be invalid or expired.');
      setLoading(false);
    }
  }, [setStep, setError, setLoading, showPasswordStep]);

  useEffect(() => {
    if (verifyToken) {
      // Not awaited on purpose: handleVerify catches its own failures.
      void (async () => {
        await handleVerify(verifyToken);
      })();
    }
    // An answer for a link the page no longer holds (signed in, or gone) changes nothing.
    return () => {
      latestRef.current = null;
    };
  }, [verifyToken, handleVerify]);

  return { setupToken, verifiedUsername };
}
