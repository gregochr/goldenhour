import { useState } from 'react';
import { updateUserEmail, updateUserRole } from '../api/userApi.js';
import { emailProblem } from '../utils/userAdmin.js';

/**
 * Edit account's draft and its save. The email is written first and the role only after it, each only when it
 * changed. When the email saved and the role did not, the list is read again and the server's email message stays
 * beside the error.
 *
 * @param {object} args
 * @param {object} args.user the account as the list now has it
 * @param {(message: string|null) => void} args.onSaved told after a save, with the server's email message
 * @param {(message: string|null) => Promise<void>|void} args.onPartial told when the email saved but the role did not
 * @returns {object} the two fields and their setters, {@code saving}, {@code error}, {@code notice} and
 *   {@code handleSave}
 */
export default function useAccountEdit({ user, onSaved, onPartial }) {
  const [email, setEmail] = useState(user.email || '');
  const [role, setRole] = useState(user.role);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);

  async function handleSave() {
    const trimmed = email.trim();
    const problem = emailProblem(trimmed);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setSaving(true);
    try {
      let message = null;
      let emailSaved = false;
      if (trimmed !== (user.email || '')) {
        const result = await updateUserEmail(user.id, trimmed);
        emailSaved = true;
        if (result?.message && result.message !== 'Updated') message = result.message;
      }
      if (role !== user.role) {
        try {
          await updateUserRole(user.id, role);
        } catch (err) {
          if (emailSaved) {
            setNotice(message);
            await onPartial();
          }
          throw err;
        }
      }
      onSaved(message);
    } catch (err) {
      setError(err?.response?.data?.error ?? 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  }

  return { email, setEmail, role, setRole, saving, error, notice, handleSave };
}
