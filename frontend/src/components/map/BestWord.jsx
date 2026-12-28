import PropTypes from 'prop-types';
import RatingText from './RatingText.jsx';
import VerdictMark from './VerdictMark.jsx';

/**
 * The best place in a row, on a window that speaks words: "best", its mark and its word.
 *
 * @param {object} props
 * @param {number} props.rating the best rating, 1 to 5
 * @param {string} props.color the ramp's colour for it
 * @param {string} [props.testId] the mark's test id
 * @param {string} [props.eventType] the window's kind
 * @returns {import('react').ReactElement}
 */
export default function BestWord({
  rating, color, testId, eventType,
}) {
  return (
    <>
      best
      {' '}
      <VerdictMark rating={rating} color={color} testId={testId} eventType={eventType} />
      {' '}
      <RatingText rating={rating} eventType={eventType} />
    </>
  );
}

BestWord.propTypes = {
  rating: PropTypes.number.isRequired,
  color: PropTypes.string.isRequired,
  testId: PropTypes.string,
  eventType: PropTypes.string,
};
