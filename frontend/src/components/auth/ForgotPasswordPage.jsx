import React from 'react';
import PropTypes from 'prop-types';
import useForgotPassword from '../../hooks/useForgotPassword.js';
import TurnstileCheck from './TurnstileCheck.jsx';
import AuthShell from './AuthShell.jsx';
import AuthHeading from './AuthHeading.jsx';

/** The one sentence the server answers for every valid address, known or not (plan §2 #12). */
const DONE_MESSAGE = "If that email has an account, we've sent a reset link.";

/** The done state: the one sentence, which takes focus, and the way back. */
function ForgotDone({ doneRef, onBackToLogin }) {
  return (
    <div className="card flex flex-col gap-4" data-testid="forgot-done">
      <AuthHeading>Reset your password</AuthHeading>
      <p
        ref={doneRef}
        tabIndex={-1}
        className="text-sm text-ink-2 focus:outline-hidden"
        role="status"
        data-testid="forgot-done-message"
      >
        {DONE_MESSAGE}
      </p>
      <button
        type="button"
        className="btn-primary"
        onClick={onBackToLogin}
        data-testid="forgot-back"
      >
        Back to sign in
      </button>
    </div>
  );
}

ForgotDone.propTypes = {
  doneRef: PropTypes.shape({ current: PropTypes.instanceOf(Element) }).isRequired,
  onBackToLogin: PropTypes.func.isRequired,
};

/**
 * The request half of the password reset: an email field, the Turnstile check (with the bounded
 * server-side fallback when the script cannot load, as on sign-in) and the done state.
 *
 * <p>The done state is shown for every 200, and says the same thing whether or not the address has
 * an account — the page must not be a way to find out which addresses do. It prints its own
 * constant rather than the response's {@code message}, so a reworded server sentence cannot make
 * the two cases differ on screen. A 400 (an invalid address, a failed challenge) and a 429 show the
 * server's sentence, and the challenge is re-armed.
 */
export default function ForgotPasswordPage({ onBackToLogin }) {
  const {
    email, setEmail, turnstile, error, pending, done, doneRef, submit,
  } = useForgotPassword();

  if (done) {
    return (
      <AuthShell>
        <ForgotDone doneRef={doneRef} onBackToLogin={onBackToLogin} />
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <form onSubmit={submit} className="card flex flex-col gap-4" data-testid="forgot-form">
        <div>
          <AuthHeading>Reset your password</AuthHeading>
          <p className="text-xs text-ink-2 mt-1">
            Enter your email and we&apos;ll send you a link.
          </p>
        </div>

        <div>
          <label className="block text-xs text-ink-2 mb-1" htmlFor="forgot-email">
            Email
          </label>
          <input
            id="forgot-email"
            type="email"
            data-testid="forgot-email"
            autoComplete="email"
            className="field"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={pending}
            required
          />
        </div>

        <TurnstileCheck turnstile={turnstile} />

        {error && (
          <p className="text-xs text-danger" role="alert" data-testid="forgot-error">
            {error}
          </p>
        )}

        <button
          type="submit"
          data-testid="forgot-submit"
          className="btn-primary"
          disabled={pending || (!turnstile.token && !turnstile.loadFailed)}
        >
          {pending ? 'Sending…' : 'Send reset link'}
        </button>

        <button
          type="button"
          className="text-xs text-ink-2 hover:text-ink text-center"
          onClick={onBackToLogin}
          data-testid="forgot-back"
        >
          Back to sign in
        </button>
      </form>
    </AuthShell>
  );
}

ForgotPasswordPage.propTypes = {
  onBackToLogin: PropTypes.func.isRequired,
};
