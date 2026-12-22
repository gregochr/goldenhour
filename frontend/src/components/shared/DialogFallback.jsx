import React, { useLayoutEffect } from 'react';
import PropTypes from 'prop-types';

/**
 * Stand-in for a lazy dialog while its chunk loads: the caller's Suspense fallback.
 *
 * <p>It is a dialog on purpose: the shell's foreign-dialog checks and the Map's Escape and outside-press rules all
 * look for `[role="dialog"][aria-modal="true"]`, so a bare null fallback leaves a window in which Escape closes what
 * is underneath (the map view), a Plan sheet or search could open over the dialog being loaded, and Ask would not
 * refuse. It answers Escape itself, in a layout effect (see `Modal`), so an early press is not lost.
 *
 * <p>It takes NO focus: the real dialog's `useDialogFocus` records the opener when it mounts.
 *
 * <p>Pressing the scrim does NOTHING, deliberately: the stand-in appears on the first click, so the second click of
 * a double-click would cancel the dialog the reader just asked for.
 *
 * <p>It registers no Back layer; the caller owns that.
 *
 * @param {object} props
 * @param {string} props.label the dialog's accessible name
 * @param {function(): void} props.onClose what Escape does: cancel the dialog
 * @param {boolean} [props.stacked] covered by another layer: no `aria-modal`, and Escape is the layer above's
 * @param {string} [props.data-testid] test id of the node
 */
export default function DialogFallback({ label, onClose, stacked = false, 'data-testid': testId }) {
  useLayoutEffect(() => {
    if (stacked) return undefined;
    const onKeyDown = (e) => { if (e.key === 'Escape' && !e.isComposing) onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [stacked, onClose]);

  return (
    <div
      role="dialog"
      aria-modal={stacked ? undefined : 'true'}
      aria-label={label}
      data-testid={testId}
      className="fixed inset-0 z-50 app-scrim"
    />
  );
}

DialogFallback.propTypes = {
  label: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
  stacked: PropTypes.bool,
  'data-testid': PropTypes.string,
};
