import React from 'react';
import PropTypes from 'prop-types';
import Modal from './Modal.jsx';

/**
 * Shared confirmation dialog with title, message, and confirm/cancel buttons.
 *
 * <p>The Back button cancels it (`back="cancel"`, running `onCancel`), as it has no Escape. While `busy` its own
 * work is in flight and Back is absorbed instead, so it cannot cancel what is already going out.
 */
export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  destructive = false,
  maxWidth = 'md',
  busy = false,
  children,
}) {
  return (
    <Modal
      label={title}
      onClose={onCancel}
      maxWidth={maxWidth}
      back={busy ? 'block' : 'cancel'}
      data-testid="confirm-dialog"
    >
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="text-sm text-ink-2">{message}</p>
      {children}
      <div className="flex justify-end gap-2">
        <button
          className="btn-secondary text-sm max-[639px]:min-h-11"
          onClick={onCancel}
          data-testid="confirm-dialog-cancel"
        >
          Cancel
        </button>
        <button
          className={`text-sm px-4 py-1.5 rounded font-medium max-[639px]:min-h-11 ${
            destructive
              ? 'bg-verdict-standdown hover:bg-verdict-standdown/85 text-wash'
              : 'btn-primary'
          }`}
          onClick={onConfirm}
          data-testid="confirm-dialog-confirm"
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

ConfirmDialog.propTypes = {
  title: PropTypes.string.isRequired,
  message: PropTypes.string.isRequired,
  confirmLabel: PropTypes.string.isRequired,
  onConfirm: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  destructive: PropTypes.bool,
  maxWidth: PropTypes.oneOf(['sm', 'md', 'lg']),
  busy: PropTypes.bool,
  children: PropTypes.node,
};
