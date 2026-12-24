import { useCallback, useEffect, useRef, useState } from 'react';
import { verifyEmail } from '../api/authApi.js';
import { STEPS } from '../utils/registerSteps.js';

/**
 * Verifies the emailed link as soon as the registration page has one.
 *
 * @param {object} page the page's {@code verifyToken} and its raw setters {@code setStep},
 *   {@code setError} and {@code setLoading}. Pass the setters themselves: anything made during a render
 *   would verify the link again on every render.
 * @returns {{setupToken: ?string, verifiedUsername: ?string}} what the password step needs
 */
export default function useVerifyLink({
  verifyToken, setStep, setError, setLoading,
}) {
  // The ROTATED setup token returned by verify, not the emailed link and not the user id, identifies the
  // account when the password is set. React state only: never storage, never the URL.
  const [setupToken, setSetupToken] = useState(null);
  // The verified account's name, for a password manager to file the new password under. Null from a server that
  // does not send it.
  const [verifiedUsername, setVerifiedUsername] = useState(null);
  // The token that has verified. StrictMode fires the verify effect twice in dev (a double click can
  // in prod): the second call loses the server's compare-and-set and fails with "already used", which
  // must not overwrite the password step the first one opened.
  const verifiedRef = useRef(null);
  // The link last asked about: a second one pasted into the tab overtakes the first, whatever answers when.
  const latestRef = useRef(null);

  // Auto-verify when verifyToken is provided
  const handleVerify = useCallback(async (token) => {
    latestRef.current = token;
    setStep(STEPS.VERIFY);
    setLoading(true);
    setError('');
    try {
      const data = await verifyEmail(token);
      if (latestRef.current !== token) return;
      verifiedRef.current = token;
      setSetupToken(data?.setupToken ?? null);
      setVerifiedUsername(data?.username ?? null);
      setError('');
      setStep(STEPS.SET_PASSWORD);
      setLoading(false);
    } catch (err) {
      // A late failure of a duplicate verify, after SET_PASSWORD opened: nothing of the page's is its to
      // change, and {@code loading} may by now be holding the password button.
      if (latestRef.current !== token || verifiedRef.current === token) return;
      setError(err?.response?.data?.error ?? 'Verification failed. The link may be invalid or expired.');
      setLoading(false);
    }
  }, [setStep, setError, setLoading]);

  useEffect(() => {
    if (verifyToken) {
      // Not awaited on purpose: handleVerify catches its own failures.
      void (async () => {
        await handleVerify(verifyToken);
      })();
    }
  }, [verifyToken, handleVerify]);

  return { setupToken, verifiedUsername };
}
