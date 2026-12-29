import PropTypes from 'prop-types';
import RatingText from './RatingText.jsx';
import VerdictMark from '../shared/VerdictMark.jsx';

/**
 * The best place in a row, on a window that speaks words: "best", its mark and its word.
 *
 * @param {object} props
 * @param {number} props.rating the best rating, 1 to 5
 * @param {string} [props.testId] the mark's test id
 * @returns {import('react').ReactElement}
 */
export default function BestWord({ rating, testId }) {
  return (
    <>
      best
      {' '}
      <VerdictMark rating={rating} testId={testId} />
      {' '}
      <RatingText rating={rating} />
    </>
  );
}

BestWord.propTypes = {
  rating: PropTypes.number.isRequired,
  testId: PropTypes.string,
};
