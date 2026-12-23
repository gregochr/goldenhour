import PropTypes from 'prop-types';

/** What a step is given of {@code useTurnstileSlot}: {@code reset} stays with the hook that sends. */
export const turnstileSlot = PropTypes.shape({
  token: PropTypes.string.isRequired,
  setToken: PropTypes.func.isRequired,
  resetKey: PropTypes.number.isRequired,
  loadFailed: PropTypes.bool.isRequired,
  setLoadFailed: PropTypes.func.isRequired,
});

/** What the waitlist step is given of {@code useWaitlistForm}: {@code open} stays with the page. */
export const waitlistForm = PropTypes.shape({
  email: PropTypes.string.isRequired,
  setEmail: PropTypes.func.isRequired,
  submitted: PropTypes.bool.isRequired,
  turnstile: turnstileSlot.isRequired,
  held: PropTypes.bool.isRequired,
  submit: PropTypes.func.isRequired,
});

/** What {@code useRegisterForm} returns. */
export const registerForm = PropTypes.shape({
  username: PropTypes.string.isRequired,
  setUsername: PropTypes.func.isRequired,
  usernameValid: PropTypes.bool.isRequired,
  emailValid: PropTypes.bool.isRequired,
  marketingOptIn: PropTypes.bool.isRequired,
  setMarketingOptIn: PropTypes.func.isRequired,
  termsAccepted: PropTypes.bool.isRequired,
  setTermsAccepted: PropTypes.func.isRequired,
  turnstile: turnstileSlot.isRequired,
  held: PropTypes.bool.isRequired,
  submit: PropTypes.func.isRequired,
});

/** What {@code useSetPassword} returns. */
export const passwordForm = PropTypes.shape({
  password: PropTypes.string.isRequired,
  setPassword: PropTypes.func.isRequired,
  confirmPassword: PropTypes.string.isRequired,
  setConfirmPassword: PropTypes.func.isRequired,
  checks: PropTypes.arrayOf(PropTypes.shape({
    label: PropTypes.string.isRequired,
    ok: PropTypes.bool.isRequired,
  })).isRequired,
  allPassed: PropTypes.bool.isRequired,
  submit: PropTypes.func.isRequired,
});

/** What {@code useResendCooldown} returns. */
export const resendForm = PropTypes.shape({
  resending: PropTypes.bool.isRequired,
  cooldown: PropTypes.number.isRequired,
  resend: PropTypes.func.isRequired,
});

/** What the sub-region step is given of {@code useRegisterSubRegions}: the postcode handlers stay with the page. */
export const subRegionChoice = PropTypes.shape({
  state: PropTypes.shape({ limit: PropTypes.number.isRequired }),
  selected: PropTypes.arrayOf(PropTypes.number).isRequired,
  choose: PropTypes.func.isRequired,
  save: PropTypes.func.isRequired,
  error: PropTypes.string.isRequired,
  busy: PropTypes.bool.isRequired,
});
