import PropTypes from 'prop-types';
import VerdictMark from '../VerdictMark.jsx';
import RatingPill from './RatingPill.jsx';
import { rampForKind } from '../../../utils/kindRamp.js';
import { useTheme } from '../../../hooks/useTheme.js';
import { ratingFace } from '../../../utils/ratingFace.js';

/**
 * A rating's word in its pill, with "Standout" and its mark beside it at 5: the place card's and Plan a shoot's card's.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @param {string} props.standoutClass the caller's styling for the Standout
 * @param {string} [props.standoutTestId]
 * @param {string} [props.markTestId]
 * @param {string} [props.eventType] the window's kind: the mark takes its ramp; the pill keeps the score ramp
 */
export default function WordPill({
  rating, standoutClass, standoutTestId, markTestId, eventType,
}) {
  const { standout, text } = ratingFace(rating, true, eventType);
  const color = rampForKind(eventType, useTheme()).hex(rating);
  return (
    <>
      <RatingPill rating={rating} words />
      {standout && (
        <>
          {' '}
          <b className={standoutClass} data-testid={standoutTestId}>
            <VerdictMark rating={rating} color={color} testId={markTestId} eventType={eventType} />
            {` ${text}`}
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
  markTestId: PropTypes.string,
  eventType: PropTypes.string,
};
