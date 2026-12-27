import React, { useState } from 'react';
import useResendCooldown from '../../hooks/useResendCooldown.js';
import { BUSY_BUTTON } from '../../utils/busyButton.js';

/**
 * Said for every address the server accepts, known or not, so the page never tells whether an account exists.
 */
const SENT = 'If that address has a registration waiting to be verified, we have emailed it a verification link. '
  + 'Use the newest one, and check your spam folder. If nothing arrives within 15 minutes, send it again.';

/** Asks for the address of an unfinished registration and has the verification link sent to it again. */
export default function RequestLinkForm() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  // The server refuses (429) only for an account that exists, so a refusal reads like a success.
  const { resending, cooldown, resend } = useResendCooldown({
    email, setError, onSent: () => setSent(true), limitIsSent: true, perAddress: true,
  });

  function submit(event) {
    event.preventDefault();
    // The last answer goes as soon as another send is accepted, so the next one is announced afresh.
    if (!resending && cooldown === 0) setSent(false);
    void resend(); // it catches its own failures
  }

  let label = 'Send a new verification email';
  if (resending) label = 'Sending…';
  else if (cooldown > 0) label = `Send again in ${cooldown}s`;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" data-testid="request-link-form">
      <p className="text-xs text-ink-2">
        Enter the email address you registered with and we&apos;ll send a new link.
      </p>
      <div>
        <label className="block text-xs text-ink-2 mb-1" htmlFor="request-link-email">Email</label>
        <input
          id="request-link-email"
          type="email"
          autoComplete="email"
          className="field"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setSent(false);
          }}
          placeholder="you@example.com"
          readOnly={resending}
          required
        />
      </div>
      {error && (
        <p className="text-xs text-danger" role="alert" data-testid="request-link-error">{error}</p>
      )}
      {/* Always in the page, so that a screen reader hears the sentence when it arrives. */}
      <p className={sent ? 'text-xs text-ink-2' : 'sr-only'} role="status">{sent ? SENT : ''}</p>
      <button
        type="submit"
        className={`btn-primary ${BUSY_BUTTON}`}
        data-testid="request-link-submit"
        aria-disabled={resending || cooldown > 0 || undefined}
        // A steady name while the count runs: see CheckEmailStep.
        aria-label={cooldown > 0 ? 'Send again in a moment' : undefined}
      >
        {label}
      </button>
    </form>
  );
}
