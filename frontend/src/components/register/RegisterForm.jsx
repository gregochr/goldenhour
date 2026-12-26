import React from 'react';
import PropTypes from 'prop-types';
import AuthHeading from '../auth/AuthHeading.jsx';
import TurnstileCheck from '../auth/TurnstileCheck.jsx';
import RegisterIdentityFields from './RegisterIdentityFields.jsx';
import RegisterConsents from './RegisterConsents.jsx';
import { BUSY_BUTTON } from '../../utils/busyButton.js';
import { registerForm } from './registerPropTypes.js';

/**
 * The registration page's first step: create an account. The state is {@code useRegisterForm}'s;
 * {@code email}, {@code error} and {@code loading} are the page's.
 */
export default function RegisterForm({
  form, email, setEmail, error, loading, onBackToLogin,
}) {
  const {
    username, setUsername, usernameValid, emailValid, marketingOptIn, setMarketingOptIn, termsAccepted,
    setTermsAccepted, turnstile, held, submit,
  } = form;

  return (
    <form onSubmit={submit} className="card flex flex-col gap-4" data-testid="register-form">
      <AuthHeading>Create an account</AuthHeading>

      <RegisterIdentityFields
        email={email}
        setEmail={setEmail}
        emailValid={emailValid}
        username={username}
        setUsername={setUsername}
        usernameValid={usernameValid}
        loading={loading}
      />

      <RegisterConsents
        termsAccepted={termsAccepted}
        setTermsAccepted={setTermsAccepted}
        marketingOptIn={marketingOptIn}
        setMarketingOptIn={setMarketingOptIn}
        loading={loading}
      />

      <TurnstileCheck turnstile={turnstile} tokenRequired />

      {error && (
        <p className="text-xs text-danger" role="alert" data-testid="reg-error">{error}</p>
      )}

      <button
        type="submit"
        data-testid="reg-submit"
        className={`btn-primary ${BUSY_BUTTON}`}
        disabled={!termsAccepted || (!held && !turnstile.token)}
        aria-disabled={held || undefined}
        aria-describedby={termsAccepted ? undefined : 'reg-terms-hint'}
      >
        {loading ? 'Creating account…' : 'Create account'}
      </button>
      {!termsAccepted && (
        <p
          id="reg-terms-hint"
          className="text-xs text-ink-2 text-center -mt-2"
          data-testid="reg-terms-hint"
        >
          Agree to the terms to continue
        </p>
      )}

      <div className="text-center">
        <button
          type="button"
          className="text-xs text-ink-2 hover:text-ink"
          onClick={onBackToLogin}
          data-testid="reg-back-to-login"
        >
          Already have an account? Sign in
        </button>
      </div>

    </form>
  );
}

RegisterForm.propTypes = {
  form: registerForm.isRequired,
  email: PropTypes.string.isRequired,
  setEmail: PropTypes.func.isRequired,
  error: PropTypes.string.isRequired,
  loading: PropTypes.bool.isRequired,
  onBackToLogin: PropTypes.func.isRequired,
};
