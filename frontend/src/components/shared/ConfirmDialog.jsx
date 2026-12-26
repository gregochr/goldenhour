import React from 'react';
import PropTypes from 'prop-types';
import Modal from './Modal.jsx';

/**
 * Shared confirmation dialog with title, message, and confirm/cancel buttons.
 *
 * <p>Escape and the Back button both cancel it (running `onCancel`). While `busy` its own work is in flight: Escape
 * does nothing and Back is absorbed, so neither can cancel what is already going out.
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
      closeOnEscape={!busy}
      data-testid="confirm-dialog"
    >
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="text-sm text-ink-2">{message}</p>
      {children}
      <div className="flex justify-end gap-2">
        <button
          className="btn-secondary text-sm max-[639px]:min-h-11 aria-disabled:opacity-50 aria-disabled:cursor-default"
          onClick={busy ? undefined : onCancel}
          aria-disabled={busy || undefined}
          data-testid="confirm-dialog-cancel"
        >
          Cancel
        </button>
        <button
          className={`text-sm px-4 py-1.5 rounded font-medium max-[639px]:min-h-11 ${
            destructive
              ? 'bg-danger hover:bg-danger/85 text-on-ink'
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
