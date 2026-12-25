import { useEffect, useRef, useState } from 'react';
import { requestPasswordReset } from '../api/authApi.js';
import useTurnstileSlot from './useTurnstileSlot.js';

/**
 * The request for a reset link: the address, the human check, the one request and the done state.
 *
 * @returns {object} what {@code ForgotPasswordPage} draws; {@code doneRef} is for the done sentence,
 *          which takes focus when it appears
 */
export default function useForgotPassword() {
  const [email, setEmail] = useState('');
  const turnstile = useTurnstileSlot();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const doneRef = useRef(null);

  // The submit button the reader pressed unmounts with the form, which would drop focus to <body>
  // and leave a screen reader silent (a live region injected already populated is not announced).
  // Moving focus to the sentence reads it out and keeps the keyboard where the reader was.
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  async function submit(event) {
    event.preventDefault();
    if (pending || (!turnstile.token && !turnstile.loadFailed)) return;
    setError('');
    setPending(true);
    try {
      await requestPasswordReset(email, turnstile.token);
      setDone(true);
    } catch (err) {
      setError(err?.response?.data?.error ?? 'Something went wrong. Please try again.');
      turnstile.reset();
    } finally {
      setPending(false);
    }
  }

  return {
    email, setEmail, turnstile, error, pending, done, doneRef, submit,
  };
}
