import PropTypes from 'prop-types';
import VerdictMark from '../../shared/VerdictMark.jsx';
import RatingPill from './RatingPill.jsx';
import { ratingFace } from '../../../utils/ratingFace.js';

/**
 * A rating's word in its pill, with "Standout" beside it at 5: the place card's and Plan a shoot's card's. The plan card
 * draws the word's mark before "Standout"; the place card does not, its pill carrying that colour already.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @param {string} props.standoutClass the caller's styling for the Standout
 * @param {string} [props.standoutTestId]
 * @param {boolean} [props.withMark] draw the mark before "Standout"
 * @param {string} [props.eventType] the window's kind: the pill's and mark's colour, and Standout, follow it
 */
export default function WordPill({
  rating, standoutClass, standoutTestId, withMark = false, eventType,
}) {
  const { standout, text } = ratingFace(rating, true, eventType);
  return (
    <>
      <RatingPill rating={rating} words eventType={eventType} />
      {standout && (
        <>
          {' '}
          <b className={standoutClass} data-testid={standoutTestId}>
            {withMark && (
              <>
                <VerdictMark rating={rating} eventType={eventType} />
                {' '}
              </>
            )}
            {text}
          </b>
        </>
      )}
    </>
  );
}

WordPill.propTypes = {
  rating: PropTypes.number.isRequired,
  standoutClass: PropTypes.string.isRequired,
  standoutTestId: PropTypes.string,
  withMark: PropTypes.bool,
  eventType: PropTypes.string,
};
