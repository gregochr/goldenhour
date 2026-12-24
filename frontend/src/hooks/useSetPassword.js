import { useState } from 'react';
import { setPasswordForNewUser } from '../api/authApi.js';
import { STEPS } from '../utils/registerSteps.js';

/**
 * The password step: the two fields, the rules they must pass, and the one request, which signs the new
 * account in. {@code loading} belongs to the registration page and is shared with its other steps.
 *
 * @param {object} page the {@code setupToken} from the verified link, the page's {@code loading}, its raw
 *   setters {@code setStep}, {@code setError} and {@code setLoading}, and {@code completeRegistration}
 *   from the auth context, and {@code savingRef}, set for as long as the request is in flight
 * @returns {object} what {@code SetPasswordStep} draws
 */
export default function useSetPassword({
  setupToken, loading, setStep, setError, setLoading, completeRegistration, savingRef,
}) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const checks = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    { label: 'One uppercase letter', ok: /[A-Z]/.test(password) },
    { label: 'One lowercase letter', ok: /[a-z]/.test(password) },
    { label: 'One number', ok: /[0-9]/.test(password) },
    { label: 'One special character', ok: /[^A-Za-z0-9]/.test(password) },
    { label: 'Passwords match', ok: confirmPassword.length > 0 && password === confirmPassword },
  ];
  const allPassed = checks.every((c) => c.ok);

  async function submit(event) {
    event.preventDefault();
    if (loading || !allPassed) return;
    setError('');
    setLoading(true);
    savingRef.current = true;
    try {
      const data = await setPasswordForNewUser(setupToken, password);
      completeRegistration(data);
      setStep(STEPS.HOME);
    } catch (err) {
      setError(err?.response?.data?.error ?? 'Failed to set password. Please try again.');
    } finally {
      savingRef.current = false;
      setLoading(false);
    }
  }

  return {
    password, setPassword, confirmPassword, setConfirmPassword, checks, allPassed, submit,
  };
}
