import React from 'react';
import PropTypes from 'prop-types';
import TurnstileWidget from '../TurnstileWidget.jsx';
import AuthHeading from '../auth/AuthHeading.jsx';
import { BUSY_BUTTON } from '../../utils/busyButton.js';
import { waitlistForm } from './registerPropTypes.js';

/**
 * The registration page's waitlist step: leave an address when early access is full. The state is
 * {@code useWaitlistForm}'s; {@code error} and {@code loading} are the page's.
 */
export default function WaitlistStep({
  waitlist, error, loading, onBackToLogin,
}) {
  const {
    email, setEmail, submitted, turnstile, held, submit,
  } = waitlist;

  return (
    <div className="card flex flex-col gap-4" data-testid="waitlist-step">
      {!submitted ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <AuthHeading>Early access is full</AuthHeading>
          <p className="text-xs text-ink-2">
            We&apos;re currently at capacity. Leave your email and we&apos;ll email you an invitation when a
            place opens.
          </p>
          <div>
            <label className="block text-xs text-ink-2 mb-1" htmlFor="waitlist-email">Email</label>
            <input
              id="waitlist-email"
              type="email"
              data-testid="waitlist-email"
              autoComplete="email"
              className="field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              readOnly={loading}
              required
            />
          </div>
          {!turnstile.loadFailed && (
            <TurnstileWidget
              key={`wait-${turnstile.resetKey}`}
              onVerify={(token) => turnstile.setToken(token)}
              onExpire={() => turnstile.setToken('')}
              onLoadFail={() => turnstile.setLoadFailed(true)}
            />
          )}
          {turnstile.loadFailed && (
            <p className="text-xs text-ink-2" role="status" data-testid="waitlist-turnstile-unavailable">
              Security check couldn&apos;t load. Try another browser, or turn off your ad-blocker for this page.
            </p>
          )}
          {error && (
            <p className="text-xs text-danger" role="alert" data-testid="waitlist-error">{error}</p>
          )}
          <button
            type="submit"
            className={`btn-primary ${BUSY_BUTTON}`}
            data-testid="waitlist-submit"
            disabled={!held && !turnstile.token}
            aria-disabled={held || undefined}
          >
            {loading ? 'Submitting…' : 'Notify me'}
          </button>
        </form>
      ) : (
        <>
          <AuthHeading>You&apos;re on the list</AuthHeading>
          <p className="text-xs text-ink-2" data-testid="waitlist-success">
            We&apos;ll email you an invitation when a place opens.
          </p>
        </>
      )}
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

WaitlistStep.propTypes = {
  waitlist: waitlistForm.isRequired,
  error: PropTypes.string.isRequired,
  loading: PropTypes.bool.isRequired,
  onBackToLogin: PropTypes.func.isRequired,
};
