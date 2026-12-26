import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import { createUser } from '../../api/userApi.js';
import { ROLE_OPTIONS, emailProblem, unansweredAct } from '../../utils/userAdmin.js';
import { EMAIL_PATTERN } from '../../utils/emailPattern.js';
import { inputClass, labelClass, selectClass } from './userFormClasses.js';
import useLateRefusal from '../../hooks/useLateRefusal.js';
import { noAnswer } from '../../utils/placeSentences.js';

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,30}$/;

/** The new account's username and email, each marked once something wrong is typed. */
function AccountFields({ username, onUsernameChange, usernameValid, email, onEmailChange, emailValid }) {
  return (
    <>
      <div>
        <label htmlFor="add-user-username" className={labelClass}>Username</label>
        <input
          id="add-user-username"
          type="text"
          autoComplete="off"
          className={`${inputClass} ${username.length > 0 && !usernameValid ? '!border-danger' : ''}`}
          placeholder="e.g. janesmith"
          value={username}
          onChange={(e) => onUsernameChange(e.target.value)}
        />
        <p className={`mt-1 text-xs ${username.length > 0 && !usernameValid ? 'text-danger' : 'text-ink-3'}`}>
          3-30 characters, letters, numbers, hyphens, or underscores
        </p>
      </div>
      <div>
        <label htmlFor="add-user-email" className={labelClass}>Email</label>
        <input
          id="add-user-email"
          type="email"
          autoComplete="off"
          className={`${inputClass} ${email.length > 0 && !emailValid ? '!border-danger' : ''}`}
          placeholder="jane@example.com"
          value={email}
          onChange={(e) => onEmailChange(e.target.value)}
        />
        {email.length > 0 && !emailValid && (
          <p className="mt-1 text-xs text-danger">Please enter a valid email address</p>
        )}
      </div>
    </>
  );
}

AccountFields.propTypes = {
  username: PropTypes.string.isRequired,
  onUsernameChange: PropTypes.func.isRequired,
  usernameValid: PropTypes.bool.isRequired,
  email: PropTypes.string.isRequired,
  onEmailChange: PropTypes.func.isRequired,
  emailValid: PropTypes.bool.isRequired,
};

/** The new account's temporary password, masked until the admin asks to see it. */
function NewPasswordField({ value, onChange }) {
  const [showPassword, setShowPassword] = useState(false);
  return (
    <div>
      <label htmlFor="add-user-password" className={labelClass}>Password</label>
      <div className="relative">
        <input
          id="add-user-password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="new-password"
          className={`${inputClass} pr-16`}
          placeholder="Temporary password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          onClick={() => setShowPassword((v) => !v)}
          className="absolute inset-y-0 right-0 flex items-center px-3 text-xs text-ink-2 hover:text-ink"
        >
          {showPassword ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}

NewPasswordField.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired };

/** The notices' key for a refused add. */

/** A refused add: what the form says, what is said elsewhere, and its key. */
function addRefusal(username, err) {
  const reason = err?.response?.data?.error;
  const elsewhere = noAnswer(err) ? unansweredAct(`add ${username}`) : `Couldn't add ${username}: ${reason ?? 'try again.'}`;
  return [reason ?? 'Failed to create user.', elsewhere, username];
}

/**
 * Add user, opened in the panel so the list stays where it is (handoff B7). The same fields and checks as the
 * screen it replaces; the role options read Lite, Pro and Admin while the values stay {@code LITE_USER} and so on.
 *
 * @param {object} props
 * @param {() => void} props.onClose closes the panel
 * @param {(created: object) => Promise<void>|void} props.onCreated told the created user once the server has made
 *   it; the form stays busy until it has finished
 * @param {(message: string) => void} props.onToast says a refusal that lands after the form has gone
 */
export default function UserAddPanel({ onClose, onCreated, onToast }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('LITE_USER');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // Set at once, so that two presses before the form has redrawn send one request.
  const sending = useRef(false);
  const begin = useLateRefusal(onToast);

  const usernameValid = USERNAME_PATTERN.test(username.trim());
  const emailValid = EMAIL_PATTERN.test(email.trim());

  async function handleCreate() {
    if (sending.current) return;
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();
    if (!trimmedUsername || !password.trim()) {
      setError('Username and password are required.');
      return;
    }
    if (!usernameValid) {
      setError('Username must be 3-30 characters: letters, numbers, hyphens, or underscores.');
      return;
    }
    const problem = emailProblem(trimmedEmail);
    if (problem) {
      setError(problem);
      return;
    }
    sending.current = true;
    setError('');
    setSaving(true);
    const refused = begin(`add:${trimmedUsername}`);
    try {
      const created = await createUser({ username: trimmedUsername, password, email: trimmedEmail, role });
      await onCreated(created);
    } catch (err) {
      refused(setError, ...addRefusal(trimmedUsername, err));
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  return (
    <PanelShell title="Add user" onClose={onClose} testIdPrefix="user-panel" testId="user-add-panel">
      <div className="flex flex-col gap-4 px-[18px] py-4 max-[639px]:px-4">
        <AccountFields
          username={username}
          onUsernameChange={setUsername}
          usernameValid={usernameValid}
          email={email}
          onEmailChange={setEmail}
          emailValid={emailValid}
        />
        <NewPasswordField value={password} onChange={setPassword} />
        <div>
          <label htmlFor="add-user-role" className={labelClass}>Role</label>
          <select id="add-user-role" className={selectClass} value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>

        {error && <p className="text-xs text-danger" role="alert">{error}</p>}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            className="rounded-sm px-1 py-0.5 text-sm text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus max-[639px]:min-h-11"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button type="button" className="btn-primary max-[639px]:min-h-11" onClick={handleCreate} disabled={saving} data-testid="create-user">
            {saving ? 'Saving...' : 'Create user'}
          </button>
        </div>
      </div>
    </PanelShell>
  );
}

UserAddPanel.propTypes = {
  onClose: PropTypes.func.isRequired,
  onCreated: PropTypes.func.isRequired,
  onToast: PropTypes.func.isRequired,
};
