import { useActionState, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import useTurnstileSlot from './useTurnstileSlot.js';
import { UNREACHABLE_MESSAGE } from '../utils/sessionAnswer.js';

const INVALID_MESSAGE = 'Invalid username or password.';

/**
 * The sentence for a failed sign-in: the server's own refusal, else by whether it refused the credentials.
 * A 5xx's {@code error} is a status name, not something to show a reader.
 */
function failureSentence(err) {
  const status = err?.response?.status;
  if (status >= 500) return UNREACHABLE_MESSAGE;
  const fallback = status === 401 ? INVALID_MESSAGE : UNREACHABLE_MESSAGE;
  return err?.response?.data?.error ?? fallback;
}

/**
 * The sign-in form's state: the form action, which reads the fields out of its {@code FormData}, and the
 * human check, whose token travels in the same data and is spent by a failed attempt.
 *
 * <p>A form action resets the form, so a failure hands back the username typed (never the password) for the
 * field's default, and counts the failures, so that the same sentence is announced again.
 *
 * @returns {object} what {@code LoginPage} draws
 */
export default function useSignIn() {
  const { login, sessionExpired } = useAuth();
  const turnstile = useTurnstileSlot();
  // A second press before the button's disabled state is drawn: the form action would queue it and sign in twice.
  const sending = useRef(false);

  const [result, submitAction, isPending] = useActionState(async (prev, formData) => {
    const token = formData.get('turnstile-token');
    const username = formData.get('username');
    const failed = (error) => {
      sending.current = false;
      return { error, username, failures: prev.failures + 1 };
    };
    if (!token && !turnstile.loadFailed) return failed('Please complete the verification challenge.');
    try {
      await login(username, formData.get('password'), token);
      sending.current = false;
      return { error: '', username: '', failures: prev.failures };
    } catch (err) {
      turnstile.reset();
      return failed(failureSentence(err));
    }
  }, { error: '', username: '', failures: 0 });

  /** Refuses a second submit while one is out: a prevented submit runs no form action. */
  const onSubmit = (event) => {
    if (sending.current) event.preventDefault();
    else sending.current = true;
  };

  return {
    sessionExpired, turnstile, ...result, submitAction, onSubmit, isPending,
  };
}
