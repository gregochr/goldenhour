import PropTypes from 'prop-types';

/** What {@code useTurnstileSlot} returns. */
export const turnstileSlot = PropTypes.shape({
  token: PropTypes.string.isRequired,
  setToken: PropTypes.func.isRequired,
  resetKey: PropTypes.number.isRequired,
  loadFailed: PropTypes.bool.isRequired,
  setLoadFailed: PropTypes.func.isRequired,
});

/** What {@code useWaitlistForm} returns. */
export const waitlistForm = PropTypes.shape({
  email: PropTypes.string.isRequired,
  setEmail: PropTypes.func.isRequired,
  submitted: PropTypes.bool.isRequired,
  turnstile: turnstileSlot.isRequired,
  held: PropTypes.bool.isRequired,
  submit: PropTypes.func.isRequired,
});
