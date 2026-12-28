import PropTypes from 'prop-types';
import RatingMark from './RatingMark.jsx';
import RatingText from './RatingText.jsx';

/**
 * The best place in a row, on a window that speaks words: "best", its mark and its word. A Standout prints that one
 * word and speaks "Worth it" after it, so the visible words still lead the accessible name.
 *
 * @param {object} props
 * @param {number} props.rating the best rating, 1 to 5
 * @param {string} props.color the ramp's colour for it
 * @param {string} [props.testId] the mark's test id
 * @returns {import('react').ReactElement}
 */
export default function BestWord({ rating, color, testId }) {
  return (
    <>
      best
      {' '}
      <RatingMark rating={rating} words color={color} testId={testId} />
      {' '}
      <RatingText rating={rating} printedFirst />
    </>
  );
}

BestWord.propTypes = {
  rating: PropTypes.number.isRequired,
  color: PropTypes.string.isRequired,
  testId: PropTypes.string,
};
