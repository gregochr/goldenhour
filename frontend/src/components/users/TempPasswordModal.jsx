import PropTypes from 'prop-types';
import Modal from '../shared/Modal.jsx';

/**
 * The one showing of a reset password. Only Done closes it: the password cannot be shown again.
 *
 * @param {object} props
 * @param {{username: string, password: string}} props.tempPassword whose password, and the password
 * @param {() => void} props.onClose discards it
 * @param {() => HTMLElement|null|undefined} props.restoreFocusFallback where focus goes on close when the button
 *   that opened this cannot take it back
 */
export default function TempPasswordModal({ tempPassword, onClose, restoreFocusFallback }) {
  return (
    <Modal
      label="Temporary password"
      onClose={onClose}
      // Back is absorbed: closing would lose a password that cannot be shown again.
      back="block"
      // Nor does a press on the scrim: only the explicit Close button discards it.
      closeOnBackdrop={false}
      restoreFocusFallback={restoreFocusFallback}
      data-testid="temp-password-modal"
    >
      <p className="text-sm font-semibold text-ink">
        Temporary password for <span className="text-on">{tempPassword.username}</span>
      </p>
      <div className="flex items-center gap-2">
        <code
          className="flex-1 tabular-nums text-base bg-chip border border-line rounded px-3 py-2 text-ok tracking-widest select-all"
          data-testid="temp-password-value"
        >
          {tempPassword.password}
        </code>
        <button
          className="btn-secondary text-xs shrink-0 max-[639px]:min-h-11"
          onClick={() => navigator.clipboard.writeText(tempPassword.password)}
          data-testid="copy-temp-password"
        >
          Copy
        </button>
      </div>
      <p className="text-xs text-ink-2">
        The user will be required to change this password on next login.
      </p>
      <button
        className="btn-primary text-sm self-end max-[639px]:min-h-11"
        onClick={onClose}
        data-testid="close-temp-password-modal"
      >
        Done
      </button>
    </Modal>
  );
}

TempPasswordModal.propTypes = {
  tempPassword: PropTypes.shape({
    username: PropTypes.string.isRequired,
    password: PropTypes.string.isRequired,
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  restoreFocusFallback: PropTypes.func.isRequired,
};
