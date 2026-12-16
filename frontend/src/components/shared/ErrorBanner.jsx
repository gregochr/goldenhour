import PropTypes from 'prop-types';

/**
 * Shared error banner — renders nothing when message is falsy.
 */
export default function ErrorBanner({ message, className = '', 'data-testid': testId }) {
  if (!message) return null;

  return (
    <div className={`bg-danger/10 border border-verdict-standdown rounded-lg p-4 ${className}`.trim()} data-testid={testId}>
      <p className="text-danger text-sm">{message}</p>
    </div>
  );
}

ErrorBanner.propTypes = {
  message: PropTypes.string,
  className: PropTypes.string,
  'data-testid': PropTypes.string,
};
