import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { ViewError } from '../runs/RunsViewState.jsx';
import focusHandoff from '../../utils/focusHandoff.js';

/**
 * A list that could not load: the words and a Retry. One Retry is out at a time, the box busy meanwhile; one that fails
 * too is said. When a Retry succeeds the box goes; if it held focus, focus moves to {@code landOn} inside the nearest
 * {@code within}.
 */
export default function RetryError({ message, onRetry, testId, within, landOn, className = undefined }) {
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failedAgain, setFailedAgain] = useState(false);
  if (!message) {
    if (failedAgain) setFailedAgain(false);
    return null;
  }
  const retry = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    // Cleared as it is sent, so that a second failure is announced again.
    setFailedAgain(false);
    await onRetry();
    sending.current = false;
    setBusy(false);
    setFailedAgain(true);
  };
  const hand = focusHandoff((node) => {
    const root = node.closest(within);
    return () => root?.querySelector(landOn);
  });
  const words = failedAgain ? `${message.replace(/\.$/, '')}. Tried again: still failing.` : message;
  return (
    <div ref={hand} className={className} aria-busy={busy || undefined}>
      <ViewError message={words} onRetry={retry} testId={testId} />
    </div>
  );
}

RetryError.propTypes = {
  message: PropTypes.string,
  onRetry: PropTypes.func.isRequired,
  testId: PropTypes.string.isRequired,
  within: PropTypes.string.isRequired,
  landOn: PropTypes.string.isRequired,
  className: PropTypes.string,
};
