import PropTypes from 'prop-types';
import { textButtonClass } from '../users/userFormClasses.js';

/**
 * What a filtered Data list says when nothing matches: the sentence and, while a filter is set, Clear filters. It
 * returns the two as siblings, so the caller keeps the box around them (the same box its grid sits in).
 *
 * @param {object} props
 * @param {string} props.message the sentence ("No users match.")
 * @param {(() => void)|null} props.onClear clears the filters; null when none is set, and the button is left out
 * @param {string} props.clearTestId the button's test id
 */
export default function NoMatch({ message, onClear = null, clearTestId }) {
  return (
    <>
      <p className="text-sm text-ink-2">{message}</p>
      {onClear && (
        <button type="button" className={`${textButtonClass} underline`} onClick={onClear} data-testid={clearTestId}>
          Clear filters
        </button>
      )}
    </>
  );
}

NoMatch.propTypes = {
  message: PropTypes.string.isRequired,
  onClear: PropTypes.func,
  clearTestId: PropTypes.string.isRequired,
};
