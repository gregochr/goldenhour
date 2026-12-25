import React from 'react';
import PropTypes from 'prop-types';
import useSignIn from '../hooks/useSignIn.js';
import TurnstileCheck from './auth/TurnstileCheck.jsx';
import AuthShell from './auth/AuthShell.jsx';
import AuthHeading from './auth/AuthHeading.jsx';
import PasswordInput from './auth/PasswordInput.jsx';

/** The password field under its label, with "Forgot password?" on the label's row when there is a way there. */
function LoginPasswordRow({ onForgotPassword, disabled }) {
  return (
    <div>
      <div className="flex justify-between items-baseline mb-1">
        <label className="block text-xs text-ink-2" htmlFor="login-password">
          Password
        </label>
        {onForgotPassword && (
          <button
            type="button"
            className="text-xs text-on underline underline-offset-2 hover:decoration-2"
            onClick={onForgotPassword}
            data-testid="login-forgot-link"
          >
            Forgot password?
          </button>
        )}
      </div>
      <PasswordInput
        id="login-password"
        name="password"
        testId="login-password"
        autoComplete="current-password"
        disabled={disabled}
      />
    </div>
  );
}

LoginPasswordRow.propTypes = {
  onForgotPassword: PropTypes.func,
  disabled: PropTypes.bool.isRequired,
};

/**
 * Full-page login form rendered when the user has no valid session. The first field takes a
 * username or an email address (the wire field stays {@code username}); "Forgot password?" sits on
 * the password label's row and appears only when the gate hands in {@code onForgotPassword}.
 */
export default function LoginPage({ onRegister = null, onForgotPassword = null }) {
  const {
    sessionExpired, turnstile, error, submitAction, isPending,
  } = useSignIn();

  return (
    <AuthShell>
      <form
        action={submitAction}
        className="card flex flex-col gap-4"
      >
        {sessionExpired && (
          <p className="text-sm text-ink-2" data-testid="session-expired-message">
            Your session expired. Please sign in again.
          </p>
        )}

        <AuthHeading>Sign in</AuthHeading>

        <div>
          <label className="block text-xs text-ink-2 mb-1" htmlFor="login-username">
            Username or email
          </label>
          <input
            id="login-username"
            name="username"
            type="text"
            data-testid="login-username"
            autoComplete="username"
            className="field"
            disabled={isPending}
            required
          />
        </div>

        <LoginPasswordRow onForgotPassword={onForgotPassword} disabled={isPending} />

        <input type="hidden" name="turnstile-token" value={turnstile.token} />
        <TurnstileCheck turnstile={turnstile} announced={false} />

        {error && (
          <p className="text-xs text-danger" role="alert" data-testid="login-error">
            {error}
          </p>
        )}

        <button
          type="submit"
          data-testid="login-submit"
          className="btn-primary"
          disabled={isPending || (!turnstile.token && !turnstile.loadFailed)}
        >
          {isPending ? 'Signing in…' : 'Sign in'}
        </button>

        {onRegister && (
          <div className="text-center">
            <button
              type="button"
              className="text-xs text-ink-2 hover:text-ink"
              onClick={onRegister}
              data-testid="login-register-link"
            >
              Don&apos;t have an account? Create one
            </button>
          </div>
        )}
      </form>
    </AuthShell>
  );
}

LoginPage.propTypes = {
  onRegister: PropTypes.func,
  onForgotPassword: PropTypes.func,
};
