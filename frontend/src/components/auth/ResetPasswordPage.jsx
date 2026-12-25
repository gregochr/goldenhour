import React from 'react';
import PropTypes from 'prop-types';
import useResetPassword from '../../hooks/useResetPassword.js';
import AuthShell from './AuthShell.jsx';
import AuthHeading from './AuthHeading.jsx';
import PasswordField from './PasswordField.jsx';
import PasswordChecklist from './PasswordChecklist.jsx';

/** A dead link's sentence and the one thing left to do. */
function DeadLink({ error, newLinkRef, onRequestNewLink }) {
  return (
    <>
      <p className="text-xs text-danger" role="alert" data-testid="reset-error">
        {error}
      </p>
      <button
        ref={newLinkRef}
        type="button"
        className="btn-primary"
        onClick={onRequestNewLink}
        data-testid="reset-new-link"
      >
        Request a new link
      </button>
    </>
  );
}

DeadLink.propTypes = {
  error: PropTypes.string.isRequired,
  newLinkRef: PropTypes.shape({ current: PropTypes.instanceOf(Element) }).isRequired,
  onRequestNewLink: PropTypes.func.isRequired,
};

/**
 * The redeeming half of the password reset, mounted by {@code AuthGate} for {@code /reset#token=}
 * (or the older {@code /reset?token=}), signed in or not. Nothing is requested until the reader
 * submits: the page does not look the token up, so opening the link (or a mail scanner prefetching it) cannot spend it.
 *
 * <p>On success the server answers with a full session, so the reader is signed in on this device
 * ({@code signInWithTokens}); the page then replaces the URL with {@code /} itself and hands
 * control back through {@code onDone}. It owns that cleanup, rather than the gate's effect, because
 * the gate's effect belongs to the verification token alone (plan §2 #1).
 */
export default function ResetPasswordPage({ token, onDone, onRequestNewLink }) {
  const {
    password, setPassword, confirmPassword, setConfirmPassword, checks, allPassed, error, pending, linkDead,
    newLinkRef, submit, requestNewLink,
  } = useResetPassword(token, onDone, onRequestNewLink);

  return (
    <AuthShell>
      <form onSubmit={submit} className="card flex flex-col gap-4" data-testid="reset-form">
        <div>
          <AuthHeading>Set a new password</AuthHeading>
          <p className="text-xs text-ink-2 mt-1">
            Choose a new password for your account.
          </p>
        </div>

        {linkDead ? (
          <DeadLink error={error} newLinkRef={newLinkRef} onRequestNewLink={requestNewLink} />
        ) : (
          <>
            <PasswordField
              id="reset-new"
              label="New password"
              testId="reset-new-password"
              autoComplete="new-password"
              eyeLabel="new password"
              value={password}
              onChange={(ev) => setPassword(ev.target.value)}
              disabled={pending}
            />

            <PasswordField
              id="reset-confirm"
              label="Confirm new password"
              testId="reset-confirm-password"
              autoComplete="new-password"
              eyeLabel="password confirmation"
              value={confirmPassword}
              onChange={(ev) => setConfirmPassword(ev.target.value)}
              disabled={pending}
            />

            <PasswordChecklist checks={checks} testId="reset-checklist" />

            {error && (
              <p className="text-xs text-danger" role="alert" data-testid="reset-error">
                {error}
              </p>
            )}

            <button
              type="submit"
              data-testid="reset-submit"
              className="btn-primary"
              disabled={pending || !allPassed}
            >
              {pending ? 'Saving…' : 'Set new password'}
            </button>
          </>
        )}
      </form>
    </AuthShell>
  );
}

ResetPasswordPage.propTypes = {
  token: PropTypes.string.isRequired,
  onDone: PropTypes.func.isRequired,
  onRequestNewLink: PropTypes.func.isRequired,
};
