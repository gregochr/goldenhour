import PropTypes from 'prop-types';
import RetryError from '../shared/RetryError.jsx';
import UserNotices from './UserNotices.jsx';

/** The Users screen's frame: its notices of late refusals, and the first read's progress or failure (with a Retry). */
export default function UsersScreen({
  loading, loadError, onRetry, panelOpen = false, children,
}) {
  return (
    <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="user-management">
      <UserNotices underBackBar={panelOpen} />
      {loading && <p className="p-4 text-sm text-ink-3 animate-pulse">Loading users...</p>}
      <RetryError
        message={loadError}
        onRetry={onRetry}
        testId="users-load-error"
        within='[data-testid="user-management"]'
        landOn='input[type="search"]'
        className="m-4"
      />
      {children}
    </div>
  );
}

UsersScreen.propTypes = {
  loading: PropTypes.bool.isRequired,
  loadError: PropTypes.string.isRequired,
  onRetry: PropTypes.func.isRequired,
  panelOpen: PropTypes.bool,
  children: PropTypes.node,
};
