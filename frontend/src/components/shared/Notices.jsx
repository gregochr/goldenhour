import PropTypes from 'prop-types';
import ErrorBanner from './ErrorBanner.jsx';

/** Refusals that no panel or form of their own is left to show, announced as they appear. */
export default function Notices({ notices, testId, className = '' }) {
  if (notices.length === 0) return null;
  return (
    <div role="alert" className={`flex flex-col gap-2 ${className}`.trim()}>
      {notices.map((notice) => (
        <ErrorBanner key={notice} message={notice} data-testid={testId} />
      ))}
    </div>
  );
}

Notices.propTypes = {
  notices: PropTypes.arrayOf(PropTypes.string).isRequired,
  testId: PropTypes.string.isRequired,
  className: PropTypes.string,
};
