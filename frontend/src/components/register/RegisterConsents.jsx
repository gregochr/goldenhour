import React from 'react';
import PropTypes from 'prop-types';

/** The registration form's two ticks: the terms, and the opt-in to occasional emails. */
export default function RegisterConsents({
  termsAccepted, setTermsAccepted, marketingOptIn, setMarketingOptIn, loading,
}) {
  return (
    <>
      <label className="flex items-start gap-2 cursor-pointer text-xs text-ink-2">
        <input
          type="checkbox"
          data-testid="reg-terms-accepted"
          checked={termsAccepted}
          onChange={(e) => { if (!loading) setTermsAccepted(e.target.checked); }}
          aria-disabled={loading || undefined}
          className="mt-0.5 accent-on aria-disabled:opacity-40"
        />
        {/* All three `{' '}`s in this span are LOAD-BEARING in a browser: the text and both
            links are plain inline content, so removing any one glues two words in the
            checkbox's accessible name ("…Conditions andPrivacy Policy") — measured for one
            on 2026-09-11 and for all three on 2026-09-14, confirmed against Chromium's
            native accessibility tree. */}
        <span>
          I agree to the{' '}
          <a href="https://photocast.online/terms.html" target="_blank" rel="noopener noreferrer" className="text-on underline underline-offset-2 hover:decoration-2">
            Terms &amp; Conditions
          </a>{' '}
          and{' '}
          <a href="https://photocast.online/privacy.html" target="_blank" rel="noopener noreferrer" className="text-on underline underline-offset-2 hover:decoration-2">
            Privacy Policy
          </a>
        </span>
      </label>

      <label className="flex items-start gap-2 cursor-pointer text-xs text-ink-2">
        <input
          type="checkbox"
          data-testid="reg-marketing-opt-in"
          checked={marketingOptIn}
          onChange={(e) => { if (!loading) setMarketingOptIn(e.target.checked); }}
          aria-disabled={loading || undefined}
          className="mt-0.5 accent-on aria-disabled:opacity-40"
        />
        <span>Send me occasional emails about new features and photography tips</span>
      </label>
    </>
  );
}

RegisterConsents.propTypes = {
  termsAccepted: PropTypes.bool.isRequired,
  setTermsAccepted: PropTypes.func.isRequired,
  marketingOptIn: PropTypes.bool.isRequired,
  setMarketingOptIn: PropTypes.func.isRequired,
  loading: PropTypes.bool.isRequired,
};
