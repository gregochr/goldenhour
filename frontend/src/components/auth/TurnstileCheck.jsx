import React from 'react';
import PropTypes from 'prop-types';
import TurnstileWidget from '../TurnstileWidget.jsx';
import { turnstileSlot } from '../register/registerPropTypes.js';

/** What sign-in says when the script cannot load: the server has a bounded fallback for an empty token. */
const GOES_ON = "Security check unavailable — we'll verify your sign-in another way.";
/** What registration and the waitlist say: the server wants a token, so only the reader can mend it. */
const STOPS = "Security check couldn't load. Try another browser, or turn off your ad-blocker for this page.";

/**
 * A form's human check: the widget, keyed so that {@code turnstile.reset()} draws a fresh one, or the
 * line that says the script could not load. The token lives in the form's {@code useTurnstileSlot}.
 *
 * <p>{@code tokenRequired} picks that line's words, for a form that cannot be sent without a token.
 * {@code announced} gives it {@code role="status"}; sign-in draws it without one.
 */
export default function TurnstileCheck({
  turnstile, tokenRequired = false, fallbackTestId = 'turnstile-unavailable', announced = true,
}) {
  if (turnstile.loadFailed) {
    return (
      <p className="text-xs text-ink-2" role={announced ? 'status' : undefined} data-testid={fallbackTestId}>
        {tokenRequired ? STOPS : GOES_ON}
      </p>
    );
  }
  return (
    <TurnstileWidget
      key={turnstile.resetKey}
      onVerify={(token) => turnstile.setToken(token)}
      onExpire={() => turnstile.setToken('')}
      onLoadFail={() => turnstile.setLoadFailed(true)}
    />
  );
}

TurnstileCheck.propTypes = {
  turnstile: turnstileSlot.isRequired,
  tokenRequired: PropTypes.bool,
  fallbackTestId: PropTypes.string,
  announced: PropTypes.bool,
};
