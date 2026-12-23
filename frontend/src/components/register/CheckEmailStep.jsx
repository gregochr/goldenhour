import React from 'react';
import PropTypes from 'prop-types';
import AuthHeading from '../auth/AuthHeading.jsx';
import { BUSY_BUTTON_SECONDARY } from '../../utils/busyButton.js';
import { resendForm } from './registerPropTypes.js';

/**
 * What follows a registration: the link is on its way, and can be sent again. The state of Resend is
 * {@code useResendCooldown}'s; {@code email} and {@code error} are the page's.
 */
export default function CheckEmailStep({
  email, error, resendState, onBackToLogin,
}) {
  const { resending, cooldown, resend } = resendState;

  return (
    <div className="card flex flex-col gap-4" data-testid="check-email">
      <AuthHeading>Check your email</AuthHeading>
      <p className="text-sm text-ink-2">
        We&apos;ve sent a verification link to <strong className="text-ink">{email}</strong>
      </p>
      <p className="text-xs text-ink-2">
        Click the link in the email to verify your address and complete registration.
      </p>

      {error && (
        <p className="text-xs text-danger" role="alert" data-testid="resend-error">{error}</p>
      )}

      <button
        type="button"
        className={`btn-secondary text-xs ${BUSY_BUTTON_SECONDARY}`}
        onClick={resend}
        aria-disabled={resending || cooldown > 0 || undefined}
        // The visible count changes every second and the button keeps focus: a steady name, so that a
        // screen reader is not told it sixty times.
        aria-label={cooldown > 0 ? 'Resend in a moment' : undefined}
        data-testid="resend-button"
      >
        {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend verification email'}
      </button>

      <button
        type="button"
        className="text-xs text-ink-2 hover:text-ink"
        onClick={onBackToLogin}
      >
        Back to sign in
      </button>
    </div>
  );
}

CheckEmailStep.propTypes = {
  email: PropTypes.string.isRequired,
  error: PropTypes.string.isRequired,
  resendState: resendForm.isRequired,
  onBackToLogin: PropTypes.func.isRequired,
};
