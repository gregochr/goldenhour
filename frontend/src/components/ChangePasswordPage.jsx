import React from 'react';
import useChangePassword from '../hooks/useChangePassword.js';
import TurnstileCheck from './auth/TurnstileCheck.jsx';
import AuthShell from './auth/AuthShell.jsx';
import AuthHeading from './auth/AuthHeading.jsx';
import PasswordField from './auth/PasswordField.jsx';
import PasswordChecklist from './auth/PasswordChecklist.jsx';

/**
 * Full-page form shown when a user's {@code passwordChangeRequired} flag is set.
 * The user must set a new password meeting complexity rules before entering the app.
 */
export default function ChangePasswordPage() {
  const {
    currentPassword, setCurrentPassword, newPassword, setNewPassword, confirmPassword, setConfirmPassword,
    checks, canSubmit, turnstile, error, submitAction, isPending, logout,
  } = useChangePassword();

  return (
    <AuthShell>
      <form
        action={submitAction}
        className="card flex flex-col gap-4"
      >
        <div>
          <AuthHeading>Change your password</AuthHeading>
          <p className="text-xs text-ink-2 mt-1">
            You must set a new password before accessing the app.
          </p>
          <p className="text-xs text-ink-2 mt-1" data-testid="cp-current-hint">
            Enter the temporary password you signed in with, then choose a new one.
          </p>
        </div>

        <PasswordField
          id="cp-current"
          label="Current password"
          testId="cp-current-password"
          autoComplete="current-password"
          eyeLabel="current password"
          value={currentPassword}
          onChange={(ev) => setCurrentPassword(ev.target.value)}
          disabled={isPending}
        />

        <PasswordField
          id="cp-new"
          label="New password"
          testId="cp-new-password"
          autoComplete="new-password"
          eyeLabel="new password"
          value={newPassword}
          onChange={(ev) => setNewPassword(ev.target.value)}
          disabled={isPending}
        />

        <PasswordField
          id="cp-confirm"
          label="Confirm new password"
          testId="cp-confirm-password"
          autoComplete="new-password"
          eyeLabel="password confirmation"
          value={confirmPassword}
          onChange={(ev) => setConfirmPassword(ev.target.value)}
          disabled={isPending}
        />

        <PasswordChecklist checks={checks} testId="cp-checklist" />

        <TurnstileCheck turnstile={turnstile} />

        {error && (
          <p className="text-xs text-danger" role="alert" data-testid="cp-error">
            {error}
          </p>
        )}

        <button
          type="submit"
          data-testid="cp-submit"
          className="btn-primary"
          disabled={isPending || !canSubmit}
        >
          {isPending ? 'Saving…' : 'Set new password'}
        </button>

        <button
          type="button"
          className="text-xs text-ink-2 hover:text-ink text-center"
          onClick={logout}
        >
          Sign out
        </button>
      </form>
    </AuthShell>
  );
}
