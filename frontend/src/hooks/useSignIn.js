import { useActionState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import useTurnstileSlot from './useTurnstileSlot.js';

/**
 * The sign-in form's state: the form action, which reads the fields out of its {@code FormData}, and the
 * human check, whose token travels in the same data and is spent by a failed attempt.
 *
 * @returns {object} what {@code LoginPage} draws
 */
export default function useSignIn() {
  const { login, sessionExpired } = useAuth();
  const turnstile = useTurnstileSlot();

  const [error, submitAction, isPending] = useActionState(async (_prev, formData) => {
    const token = formData.get('turnstile-token');
    if (!token && !turnstile.loadFailed) return 'Please complete the verification challenge.';
    try {
      await login(formData.get('username'), formData.get('password'), token);
      return '';
    } catch (err) {
      turnstile.reset();
      return err?.response?.data?.error ?? 'Invalid username or password.';
    }
  }, '');

  return {
    sessionExpired, turnstile, error, submitAction, isPending,
  };
}
