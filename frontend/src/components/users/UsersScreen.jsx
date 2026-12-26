import PropTypes from 'prop-types';
import RetryError from '../shared/RetryError.jsx';
import UserNotices from './UserNotices.jsx';
import UsersScreenContext from './usersScreenContext.js';
import useOnScreen from '../../hooks/useOnScreen.js';

/**
 * The Users screen's frame: its notices of late refusals, the first read's progress or failure (with a Retry), and,
 * for everything inside, the answer to whether the screen is still up.
 */
export default function UsersScreen({ loading, loadError, onRetry, children }) {
  const onScreen = useOnScreen();
  return (
    <UsersScreenContext.Provider value={onScreen}>
      <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="user-management">
        <UserNotices />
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
    </UsersScreenContext.Provider>
  );
}

UsersScreen.propTypes = {
  loading: PropTypes.bool.isRequired,
  loadError: PropTypes.string.isRequired,
  onRetry: PropTypes.func.isRequired,
  children: PropTypes.node,
};
