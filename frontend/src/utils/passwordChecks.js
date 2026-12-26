/**
 * The rules a new password must pass, as the checklist draws them: written once for registration, the
 * first-login change and the reset page. The server applies its own copy; this one is for the reader.
 *
 * @param {string} password        the new password
 * @param {string} confirmPassword the same, typed again
 * @returns {{label: string, ok: boolean}[]} in display order; the labels are the checklist's React keys
 */
export default function passwordChecks(password, confirmPassword) {
  return [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    { label: 'One uppercase letter', ok: /[A-Z]/.test(password) },
    { label: 'One lowercase letter', ok: /[a-z]/.test(password) },
    { label: 'One number', ok: /\d/.test(password) },
    { label: 'One special character', ok: /[^A-Za-z0-9]/.test(password) },
    { label: 'Passwords match', ok: confirmPassword.length > 0 && password === confirmPassword },
  ];
}
