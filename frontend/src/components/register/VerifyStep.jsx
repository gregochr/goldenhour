import React from 'react';
import PropTypes from 'prop-types';
import AuthHeading from '../auth/AuthHeading.jsx';
import RequestLinkForm from './RequestLinkForm.jsx';

/**
 * What the reader sees while the emailed link is verified, and after it is refused. {@code error} and
 * {@code loading} are the registration page's.
 */
export default function VerifyStep({ loading, error, onBackToLogin }) {
  return (
    <div className="card flex flex-col gap-4" data-testid="verify-step">
      {loading && (
        <p className="text-sm text-ink-2 animate-pulse">Verifying your email…</p>
      )}
      {!loading && error && (
        <>
          <AuthHeading>Verification failed</AuthHeading>
          <p className="text-xs text-ink-2" data-testid="verify-error">{error}</p>
          <RequestLinkForm />
          <button
            type="button"
            className="text-xs text-ink-2 hover:text-ink"
            onClick={onBackToLogin}
          >
            Back to sign in
          </button>
        </>
      )}
    </div>
  );
}

VerifyStep.propTypes = {
  loading: PropTypes.bool.isRequired,
  error: PropTypes.string.isRequired,
  onBackToLogin: PropTypes.func.isRequired,
};
