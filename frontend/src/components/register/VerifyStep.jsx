import React, { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import AuthHeading from '../auth/AuthHeading.jsx';
import RequestLinkForm from './RequestLinkForm.jsx';

/**
 * What the reader sees while the emailed link is verified, and after it is refused. {@code error} and
 * {@code loading} are the registration page's.
 */
export default function VerifyStep({ loading, error, onBackToLogin }) {
  const headingRef = useRef(null);
  const failed = !loading && Boolean(error);

  // The reader did nothing to bring the refusal up, so it is given focus, and with it, a voice.
  useEffect(() => {
    if (failed) headingRef.current.focus();
  }, [failed]);

  return (
    <div className="card flex flex-col gap-4" data-testid="verify-step">
      {loading && (
        <p className="text-sm text-ink-2 animate-pulse">Verifying your email…</p>
      )}
      {failed && (
        <>
          <AuthHeading ref={headingRef} describedBy="verify-error">Verification failed</AuthHeading>
          <p id="verify-error" className="text-xs text-ink-2" data-testid="verify-error">{error}</p>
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
