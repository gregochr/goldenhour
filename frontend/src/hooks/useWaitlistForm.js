import { useState } from 'react';
import { submitWaitlist } from '../api/authApi.js';
import useTurnstileSlot from './useTurnstileSlot.js';
import { STEPS } from '../utils/registerSteps.js';

/**
 * The waitlist: the address, its own Turnstile, and the one request. {@code step}, {@code error} and
 * {@code loading} belong to the registration page and are shared with its other steps.
 *
 * @param {object} page the page's {@code error} and {@code loading}, and its raw setters {@code setStep},
 *   {@code setError} and {@code setLoading}
 * @returns {object} what {@code WaitlistStep} draws, and {@code open(email)}, which a refused
 *   registration calls to carry the address over to the waitlist step
 */
export default function useWaitlistForm({
  error, loading, setStep, setError, setLoading,
}) {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  // Strict like registration: no token, no submit.
  const turnstile = useTurnstileSlot();
  // A button the reader has just pressed is never made `disabled` under them (utils/busyButton.js): it is held with
  // `aria-disabled` while its request is out, and after a refusal while the fresh challenge is still being solved.
  const held = loading || (!!error && !turnstile.token);

  function open(address) {
    setEmail(address);
    turnstile.setToken('');
    setStep(STEPS.WAITLIST);
  }

  async function submit(event) {
    event.preventDefault();
    if (loading || !turnstile.token) return;
    setError('');
    setLoading(true);
    try {
      await submitWaitlist(email, turnstile.token);
      setSubmitted(true);
    } catch (err) {
      setError(err?.response?.data?.error ?? 'Something went wrong. Please try again.');
      turnstile.reset();
    } finally {
      setLoading(false);
    }
  }

  return {
    email, setEmail, submitted, turnstile, held, open, submit,
  };
}
