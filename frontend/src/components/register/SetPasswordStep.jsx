import React from 'react';
import PropTypes from 'prop-types';
import AuthHeading from '../auth/AuthHeading.jsx';
import PasswordInput from '../auth/PasswordInput.jsx';
import PasswordChecklist from '../auth/PasswordChecklist.jsx';
import { BUSY_BUTTON } from '../../utils/busyButton.js';
import { passwordForm } from './registerPropTypes.js';

/**
 * The registration page's password step. The state is {@code useSetPassword}'s; {@code error} and
 * {@code loading} are the page's, and {@code verifiedUsername} came with the verified link.
 */
export default function SetPasswordStep({
  form, verifiedUsername = null, error, loading,
}) {
  const {
    password, setPassword, confirmPassword, setConfirmPassword, checks, allPassed, submit,
  } = form;

  return (
    <form onSubmit={submit} className="card flex flex-col gap-4" data-testid="set-password-form">
      <div>
        <AuthHeading>Set your password</AuthHeading>
        <p className="text-xs text-ink-2 mt-1">
          Your email has been verified. Choose a password to complete registration.
        </p>
      </div>

      {/* The standard pattern for password managers: present in the form and filled, but not on screen, not
          in the tab order and not announced. `display: none` or `hidden` would be skipped by some. */}
      {verifiedUsername && (
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={verifiedUsername}
          readOnly
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          data-testid="sp-username"
        />
      )}

      <div>
        <label className="block text-xs text-ink-2 mb-1" htmlFor="sp-password">Password</label>
        <PasswordInput
          id="sp-password"
          testId="sp-password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          readOnly={loading}
        />
      </div>

      <div>
        <label className="block text-xs text-ink-2 mb-1" htmlFor="sp-confirm">Confirm password</label>
        <PasswordInput
          id="sp-confirm"
          testId="sp-confirm"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          readOnly={loading}
        />
      </div>

      <PasswordChecklist checks={checks} testId="sp-checklist" />

      {error && (
        <p className="text-xs text-danger" role="alert" data-testid="sp-error">{error}</p>
      )}

      <button
        type="submit"
        data-testid="sp-submit"
        className={`btn-primary ${BUSY_BUTTON}`}
        disabled={!loading && !allPassed}
        aria-disabled={loading || undefined}
      >
        {loading ? 'Setting up…' : 'Complete registration'}
      </button>
    </form>
  );
}

SetPasswordStep.propTypes = {
  form: passwordForm.isRequired,
  verifiedUsername: PropTypes.string,
  error: PropTypes.string.isRequired,
  loading: PropTypes.bool.isRequired,
};
