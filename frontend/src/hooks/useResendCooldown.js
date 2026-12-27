import { useEffect, useState } from 'react';
import { resendVerification } from '../api/authApi.js';

/**
 * Sends the verification email again, at most once a minute. It has its own {@code resending} flag, not
 * the page's {@code loading}.
 *
 * @param {object} page the page's {@code email} and its raw setter {@code setError}; {@code onSent} is told of a
 *   send, and with {@code limitIsSent} of a 429 too, which then sets no error; with {@code perAddress} the
 *   minute holds only the address it last went to (trimmed, as the server reads it)
 * @returns {{resending: boolean, cooldown: number, resend: Function}} what {@code CheckEmailStep} and
 *   {@code RequestLinkForm} draw
 */
export default function useResendCooldown({
  email, setError, onSent = undefined, limitIsSent = false, perAddress = false,
}) {
  const [seconds, setSeconds] = useState(0);
  const [heldFor, setHeldFor] = useState('');
  const [resending, setResending] = useState(false);

  // Resend cooldown timer
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  // The server's limit is per account, so a corrected address need not wait out the typo's minute.
  const cooldown = perAddress && email.trim() !== heldFor ? 0 : seconds;

  function hold() {
    setHeldFor(email.trim());
    setSeconds(60);
  }

  async function resend() {
    // One request per press: the cooldown only starts once the server has answered.
    if (resending || cooldown > 0) return;
    setResending(true);
    setError('');
    try {
      await resendVerification(email);
      hold();
      onSent?.();
    } catch (err) {
      if (err?.response?.status === 429) {
        hold();
        if (limitIsSent) onSent?.();
        else setError('Too many requests. Please wait before trying again.');
      } else {
        setError(err?.response?.data?.error ?? 'We couldn\'t send the email. Please try again.');
      }
    } finally {
      setResending(false);
    }
  }

  return { resending, cooldown, resend };
}
