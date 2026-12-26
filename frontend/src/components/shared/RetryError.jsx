import PropTypes from 'prop-types';
import { ViewError } from '../runs/RunsViewState.jsx';
import focusHandoff from '../../utils/focusHandoff.js';

/**
 * A list that could not load: the words and a Retry. When a Retry succeeds the box goes; if it held focus, focus moves
 * to {@code landOn} inside the nearest {@code within}.
 */
export default function RetryError({ message, onRetry, testId, within, landOn, className = undefined }) {
  if (!message) return null;
  const hand = focusHandoff((node) => {
    const root = node.closest(within);
    return () => root?.querySelector(landOn);
  });
  return (
    <div ref={hand} className={className}>
      <ViewError message={message} onRetry={onRetry} testId={testId} />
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
