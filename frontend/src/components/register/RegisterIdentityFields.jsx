import React from 'react';
import PropTypes from 'prop-types';

/**
 * The registration form's two typed fields, each with its hint. They are read-only, never disabled, while
 * the request is out: a disabled field would drop the focus of a reader who pressed Enter in it.
 */
export default function RegisterIdentityFields({
  email, setEmail, emailValid, username, setUsername, usernameValid, loading,
}) {
  return (
    <>
      <div>
        <label className="block text-xs text-ink-2 mb-1" htmlFor="reg-email">Email</label>
        <input
          id="reg-email"
          type="email"
          data-testid="reg-email"
          autoComplete="email"
          aria-describedby="reg-email-hint"
          className={`field ${email.length > 0 && !emailValid ? 'field-error' : ''}`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          readOnly={loading}
          required
        />
        <p
          id="reg-email-hint"
          className={`text-xs mt-1 ${email.length > 0 && !emailValid ? 'text-danger' : 'text-ink-2'}`}
        >
          {email.length > 0 && !emailValid
            ? 'Please enter a valid email address'
            : "We'll send a link to confirm it."}
        </p>
      </div>

      <div>
        <label className="block text-xs text-ink-2 mb-1" htmlFor="reg-username">Username</label>
        <input
          id="reg-username"
          type="text"
          data-testid="reg-username"
          autoComplete="username"
          aria-describedby="reg-username-hint"
          className={`field ${username.length > 0 && !usernameValid ? 'field-error' : ''}`}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          readOnly={loading}
          required
        />
        <p
          id="reg-username-hint"
          className={`text-xs mt-1 ${username.length > 0 && !usernameValid ? 'text-danger' : 'text-ink-2'}`}
        >
          3–30 letters, numbers, - or _
        </p>
      </div>
    </>
  );
}

RegisterIdentityFields.propTypes = {
  email: PropTypes.string.isRequired,
  setEmail: PropTypes.func.isRequired,
  emailValid: PropTypes.bool.isRequired,
  username: PropTypes.string.isRequired,
  setUsername: PropTypes.func.isRequired,
  usernameValid: PropTypes.bool.isRequired,
  loading: PropTypes.bool.isRequired,
};
