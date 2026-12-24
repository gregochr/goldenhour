import { useEffect, useState } from 'react';
import { resendVerification } from '../api/authApi.js';

/**
 * Sends the verification email again, at most once a minute. It has its own {@code resending} flag, not
 * the page's {@code loading}.
 *
 * @param {object} page the page's {@code email} and its raw setter {@code setError}
 * @returns {{resending: boolean, cooldown: number, resend: Function}} what {@code CheckEmailStep} draws
 */
export default function useResendCooldown({ email, setError }) {
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  // Resend cooldown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function resend() {
    // One request per press: the cooldown only starts once the server has answered.
    if (resending || cooldown > 0) return;
    setResending(true);
    setError('');
    try {
      await resendVerification(email);
      setCooldown(60);
    } catch (err) {
      if (err?.response?.status === 429) {
        setCooldown(60);
        setError('Too many requests. Please wait before trying again.');
      } else {
        setError(err?.response?.data?.error ?? 'Failed to resend. Please try again.');
      }
    } finally {
      setResending(false);
    }
  }

  return { resending, cooldown, resend };
}
