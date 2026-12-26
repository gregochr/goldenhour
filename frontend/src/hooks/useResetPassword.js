import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { resetPassword } from '../api/authApi.js';
import passwordChecks from '../utils/passwordChecks.js';

/**
 * The three sentences the server answers a dead reset link with (plan §2 #12). Only these offer
 * "Request a new link": any other 400 (a complexity failure) is the password's fault, not the
 * link's, and a new link would not help.
 */
const LINK_ERRORS = [
  'This reset link is invalid',
  'This reset link has already been used',
  'This reset link has expired',
];

/**
 * Redeeming a reset link: the two fields, the rules, the one request (which signs the reader in) and
 * the dead-link state.
 *
 * @param {string}   token            the reset link's token
 * @param {Function} onDone           called once the session is stored and the URL is {@code /}
 * @param {Function} onRequestNewLink called once the URL is {@code /}, from a dead link
 * @returns {object} what {@code ResetPasswordPage} draws; {@code newLinkRef} is for the dead link's
 *          button, which takes focus when it appears
 */
export default function useResetPassword(token, onDone, onRequestNewLink) {
  const { signInWithTokens } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const checks = passwordChecks(password, confirmPassword);
  const allPassed = checks.every((c) => c.ok);
  const linkDead = LINK_ERRORS.includes(error);
  const newLinkRef = useRef(null);

  // A dead link replaces the form, unmounting the submit button that held focus; hand it to the
  // one thing the reader can do next.
  useEffect(() => {
    if (linkDead) newLinkRef.current?.focus();
  }, [linkDead]);

  async function submit(event) {
    event.preventDefault();
    if (!allPassed || pending) return;
    setError('');
    setPending(true);
    try {
      const data = await resetPassword(token, password);
      signInWithTokens(data);
      window.history.replaceState({}, '', '/');
      onDone();
    } catch (err) {
      setError(err?.response?.data?.error ?? 'Failed to set password. Please try again.');
      setPending(false);
    }
  }

  function requestNewLink() {
    window.history.replaceState({}, '', '/');
    onRequestNewLink();
  }

  return {
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    checks,
    allPassed,
    error,
    pending,
    linkDead,
    newLinkRef,
    submit,
    requestNewLink,
  };
}
