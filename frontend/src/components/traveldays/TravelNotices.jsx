import PropTypes from 'prop-types';
import ErrorBanner from '../shared/ErrorBanner.jsx';

/** Refusals that no panel or draft bar of their own is left to show, announced as they appear. */
export default function TravelNotices({ notices, className = '' }) {
  if (notices.length === 0) return null;
  return (
    <div role="alert" className={`flex flex-col gap-2 ${className}`.trim()}>
      {notices.map((notice) => (
        <ErrorBanner key={notice} message={notice} data-testid="travel-notice" />
      ))}
    </div>
  );
}

TravelNotices.propTypes = {
  notices: PropTypes.arrayOf(PropTypes.string).isRequired,
  className: PropTypes.string,
};
