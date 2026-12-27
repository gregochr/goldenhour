import React from 'react';
import AuthHeading from '../auth/AuthHeading.jsx';

/** The last step: {@code useWelcome} ends the registration from here. */
export default function WelcomeStep() {
  return (
    <div className="card flex flex-col gap-4" data-testid="success-step">
      <AuthHeading>Welcome to PhotoCast!</AuthHeading>
      <p className="text-xs text-ink-2 animate-pulse">Redirecting…</p>
    </div>
  );
}
