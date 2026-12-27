import PropTypes from 'prop-types';
import { textButtonClass } from './userFormClasses.js';

/**
 * The reader's Edit on the phone page's back bar, where the panel's own Edit is hidden.
 *
 * @param {object} props
 * @param {number} props.userId the reader, for the test id
 * @param {() => void} props.onClick opens Edit account
 */
export default function EditReaderButton({ userId, onClick }) {
  return (
    <button
      type="button"
      className={`${textButtonClass} min-h-[44px] px-3 font-medium`}
      onClick={onClick}
      data-testid={`edit-user-${userId}`}
    >
      Edit
    </button>
  );
}

EditReaderButton.propTypes = {
  userId: PropTypes.number.isRequired,
  onClick: PropTypes.func.isRequired,
};
