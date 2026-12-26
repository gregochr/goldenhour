import { useActionState, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import passwordChecks from '../utils/passwordChecks.js';
import useTurnstileSlot from './useTurnstileSlot.js';

/**
 * The first-login password change: the three fields, the rules, the human check and the form action.
 *
 * @returns {object} what {@code ChangePasswordPage} draws; {@code canSubmit} is false while a rule is
 *          unmet or the check is unsolved
 */
export default function useChangePassword() {
  const { changePassword, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  // The Turnstile script may never load. The server answers an empty token with a bounded fallback
  // (login-registration plan §2 #4), so the reader is not stranded behind a disabled button.
  const turnstile = useTurnstileSlot();

  const checks = passwordChecks(newPassword, confirmPassword);
  // The current password is not part of the new password's checklist: the server verifies it, and the
  // form only insists that something was typed.
  const allPassed = checks.every((c) => c.ok) && currentPassword.length > 0;
  const canSubmit = allPassed && Boolean(turnstile.token || turnstile.loadFailed);

  const [error, submitAction, isPending] = useActionState(async () => {
    if (!canSubmit) return '';
    try {
      await changePassword(currentPassword, newPassword, turnstile.token);
      return '';
    } catch (err) {
      turnstile.reset();
      return err?.response?.data?.error ?? 'Failed to change password. Please try again.';
    }
  }, '');

  return {
    currentPassword,
    setCurrentPassword,
    newPassword,
    setNewPassword,
    confirmPassword,
    setConfirmPassword,
    checks,
    canSubmit,
    turnstile,
    error,
    submitAction,
    isPending,
    logout,
  };
}
