import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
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
 * <p>{@code portal} draws it under {@code <body>}, for Ask's sheet: the shell makes the app container
 * {@code inert} while that sheet is open ({@code useAppInertWhile}), so a stand-in left inside it could neither be
 * focused nor heard (`ChunkErrorBoundary`'s overlay is the same precedent).
 *
 * <p>{@code restoreFocus} is for a stand-in the reader cancelled, when no real dialog mounted to hand focus back.
 * It runs in a passive cleanup, synchronously: the shell's own passive effects clear the flags the function reads
 * in the closing commit, after child cleanups, so anything deferred would read null; and a layout cleanup could run
 * before the opener is re-enabled. It does nothing when focus is somewhere real, or when an `aria-modal` dialog is
 * in the document (the real dialog, or the chunk error, has taken the stand-in's place).
 *
 * @param {object} props
 * @param {string} props.label the dialog's accessible name
 * @param {function(): void} props.onClose what Escape does: cancel the dialog
 * @param {boolean} [props.stacked] covered by another layer: no `aria-modal`, and Escape is the layer above's
 * @param {string} [props.data-testid] test id of the node
 * @param {boolean} [props.portal] draw it under {@code <body>}
 * @param {?function(): ?Element} [props.restoreFocus] where focus goes if the stand-in goes and leaves it nowhere
 */
export default function DialogFallback({
  label, onClose, stacked = false, portal = false, restoreFocus = null, 'data-testid': testId,
}) {
  const restoreRef = useRef(restoreFocus);
  useLayoutEffect(() => { restoreRef.current = restoreFocus; });

  useEffect(() => () => {
    const focused = document.activeElement;
    const nowhere = !focused || focused === document.body || focused === document.documentElement;
    if (!nowhere || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    restoreRef.current?.()?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (stacked) return undefined;
    const onKeyDown = (e) => { if (e.key === 'Escape' && !e.isComposing) onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [stacked, onClose]);

  const node = (
    <div
      role="dialog"
      aria-modal={stacked ? undefined : 'true'}
      aria-label={label}
      data-testid={testId}
      className="fixed inset-0 z-50 app-scrim"
    />
  );
  return portal ? createPortal(node, document.body) : node;
}

DialogFallback.propTypes = {
  label: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
  stacked: PropTypes.bool,
  portal: PropTypes.bool,
  restoreFocus: PropTypes.func,
  'data-testid': PropTypes.string,
};
