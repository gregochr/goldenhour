import { useState } from 'react';
import { register } from '../api/authApi.js';
import useTurnstileSlot from './useTurnstileSlot.js';
import { STEPS } from '../utils/registerSteps.js';

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,30}$/;
// After the domain's first character, everything up to the next dot is dot-free, so there is one way to
// match it.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@][^\s@.]*\.[^\s@]+$/;

/**
 * The registration form: the username, the two ticks, its own Turnstile, and the one request.
 * {@code email}, {@code error} and {@code loading} belong to the registration page and are shared with
 * its other steps.
 *
 * @param {object} page the page's {@code email}, {@code error}, {@code loading} and {@code inviteToken},
 *   its raw setters {@code setStep}, {@code setError} and {@code setLoading}, and {@code openWaitlist},
 *   called with the address when early access is full
 * @returns {object} what {@code RegisterForm} draws
 */
export default function useRegisterForm({
  email, error, loading, inviteToken, setStep, setError, setLoading, openWaitlist,
}) {
  const [username, setUsername] = useState('');
  // Marketing consent is an active opt-in (UK PECR/GDPR): unticked until the reader ticks it.
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  // The Turnstile script can fail to load (blocked, or the domain is not whitelisted). Unlike sign-in,
  // registration has NO server-side fallback (login-registration plan §4 #1): the form says so and
  // the submit cannot send (`disabled`, or held after a refusal).
  const turnstile = useTurnstileSlot();
  const usernameValid = USERNAME_PATTERN.test(username);
  const emailValid = EMAIL_PATTERN.test(email);
  // A button the reader has just pressed is never made `disabled` under them (utils/busyButton.js): it is held with
  // `aria-disabled` while its request is out, and after a refusal while the fresh challenge is still being solved.
  const held = loading || (!!error && !turnstile.token);

  async function submit(event) {
    event.preventDefault();
    // A held button (see `held`) still submits: refused here, so the server's reason stays on screen.
    if (held) return;
    if (!emailValid) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!usernameValid) {
      setError('Username must be 3-30 characters: letters, numbers, hyphens, or underscores.');
      return;
    }
    if (!turnstile.token) {
      setError('Please complete the verification challenge.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await register({
        username,
        email,
        turnstileToken: turnstile.token,
        marketingEmailOptIn: marketingOptIn,
        termsAccepted,
        inviteToken,
      });
      setStep(STEPS.CHECK_EMAIL);
    } catch (err) {
      if (err?.response?.status === 403) {
        openWaitlist(email);
      } else {
        setError(err?.response?.data?.error ?? 'Registration failed. Please try again.');
        turnstile.reset();
      }
    } finally {
      setLoading(false);
    }
  }

  return {
    username,
    setUsername,
    usernameValid,
    emailValid,
    marketingOptIn,
    setMarketingOptIn,
    termsAccepted,
    setTermsAccepted,
    turnstile,
    held,
    submit,
  };
}
