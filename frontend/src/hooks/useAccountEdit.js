import { useState } from 'react';
import { updateUserEmail, updateUserRole } from '../api/userApi.js';
import { emailProblem, unansweredAct } from '../utils/userAdmin.js';
import useLateRefusal from './useLateRefusal.js';
import { noAnswer } from '../utils/placeSentences.js';

/** A refused save, as the form says it and as the toast does once the form has gone. */
function saveRefusal(err, username) {
  const reason = err?.response?.data?.error;
  return [reason ?? 'Failed to save changes.', `Couldn't save ${username}: ${reason ?? 'try again.'}`];
}

/**
 * Edit account's draft and its save. A field holds only what differs from the account, and otherwise follows it, so
 * that a list read again behind an open form is never written back. The email is written first and the role only after it, each only when it
 * changed. When the email saved and the role did not, the list is read again and the server's email message stays
 * beside the error.
 *
 * @param {object} args
 * @param {object} args.user the account as the list now has it
 * @param {(message: string|null) => void} args.onSaved told after a save, with the server's email message
 * @param {(message: string|null) => Promise<void>|void} args.onPartial told when the email saved but the role did not
 * @param {(message: string) => void} args.onToast says a refusal that lands after the form has gone
 * @returns {object} the two fields and their setters, {@code saving}, {@code error}, {@code notice} and
 *   {@code handleSave}
 */
export default function useAccountEdit({ user, onSaved, onPartial, onToast }) {
  const [emailDraft, setEmail] = useState(null);
  const [roleDraft, setRole] = useState(null);
  const email = emailDraft ?? (user.email || '');
  const role = roleDraft ?? user.role;
  const begin = useLateRefusal(onToast);
  // A field put back to what is saved is no draft: it follows the account again.
  const typeEmail = (value) => setEmail(value === (user.email || '') ? null : value);
  const pickRole = (value) => setRole(value === user.role ? null : value);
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
    // Keyed by what is sent, so that a later save of one field says nothing about an earlier save of the other.
    let refused = null;
    try {
      let message = null;
      let emailSaved = false;
      if (trimmed !== (user.email || '')) {
        refused = begin(`edit-email:${user.id}`);
        const result = await updateUserEmail(user.id, trimmed);
        emailSaved = true;
        if (result?.message && result.message !== 'Updated') message = result.message;
      }
      if (role !== user.role) {
        refused = begin(`edit-role:${user.id}`);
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
      const [message, toast] = saveRefusal(err, user.username);
      refused(setError, message, noAnswer(err) ? unansweredAct(`save ${user.username}`) : toast, user.username);
    } finally {
      setSaving(false);
    }
  }

  return { email, setEmail: typeEmail, role, setRole: pickRole, saving, error, notice, handleSave };
}
