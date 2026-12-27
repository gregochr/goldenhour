import PropTypes from 'prop-types';
import ErrorBanner from '../shared/ErrorBanner.jsx';

/**
 * A save's refusal, announced as an alert. Draws nothing without a message.
 *
 * @param {object} props
 * @param {string} props.message
 * @param {string} props.testId the banner's test id
 * @param {string} [props.className]
 * @param {boolean} [props.hidden] said elsewhere (the phone sheet has its own line)
 */
export default function SubRegionError({ message, testId, className = undefined, hidden = false }) {
  if (!message || hidden) return null;
  return (
    <div role="alert" className={className}>
      <ErrorBanner message={message} data-testid={testId} />
    </div>
  );
}

SubRegionError.propTypes = {
  message: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
  className: PropTypes.string,
  hidden: PropTypes.bool,
};
