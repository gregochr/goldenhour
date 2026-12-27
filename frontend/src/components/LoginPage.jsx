import React, { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import useSignIn from '../hooks/useSignIn.js';
import TurnstileCheck from './auth/TurnstileCheck.jsx';
import AuthShell from './auth/AuthShell.jsx';
import AuthHeading from './auth/AuthHeading.jsx';
import PasswordInput from './auth/PasswordInput.jsx';

/** The password field under its label, with "Forgot password?" on the label's row when there is a way there. */
function LoginPasswordRow({ onForgotPassword, disabled, inputRef }) {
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
        inputRef={inputRef}
        autoComplete="current-password"
        disabled={disabled}
      />
    </div>
  );
}

LoginPasswordRow.propTypes = {
  onForgotPassword: PropTypes.func,
  disabled: PropTypes.bool.isRequired,
  inputRef: PropTypes.shape({ current: PropTypes.instanceOf(Element) }).isRequired,
};

/**
 * Full-page login form rendered when the user has no valid session. The first field takes a
 * username or an email address (the wire field stays {@code username}); "Forgot password?" sits on
 * the password label's row and appears only when the gate hands in {@code onForgotPassword}.
 */
export default function LoginPage({ onRegister = null, onForgotPassword = null }) {
  const {
    sessionExpired, turnstile, error, username, failures, submitAction, onSubmit, isPending,
  } = useSignIn();
  const passwordRef = useRef(null);

  // The fields were disabled while the request was out, which drops focus to the page. After a failure
  // the username is kept, so the password is where the reader goes next.
  useEffect(() => {
    if (failures > 0) passwordRef.current?.focus();
  }, [failures]);

  return (
    <AuthShell>
      <form
        action={submitAction}
        onSubmit={onSubmit}
        className="card flex flex-col gap-4"
      >
        {sessionExpired && (
          <p className="text-sm text-ink-2" role="status" data-testid="session-expired-message">
            You have been signed out. Please sign in again.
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
            defaultValue={username}
            disabled={isPending}
            required
          />
        </div>

        <LoginPasswordRow onForgotPassword={onForgotPassword} disabled={isPending} inputRef={passwordRef} />

        <input type="hidden" name="turnstile-token" value={turnstile.token} />
        <TurnstileCheck turnstile={turnstile} announced={false} />

        {error && (
          <p key={failures} className="text-xs text-danger" role="alert" data-testid="login-error">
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
