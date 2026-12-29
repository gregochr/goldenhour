import PropTypes from 'prop-types';
import RatingText from './RatingText.jsx';
import VerdictMark from '../shared/VerdictMark.jsx';

/**
 * The best place in a row, on a window that speaks words: "best", its mark and its word.
 *
 * @param {object} props
 * @param {number} props.rating the best rating, 1 to 5
 * @param {string} [props.testId] the mark's test id
 * @param {string} [props.eventType] the window's kind
 * @param {boolean} [props.quiet] speak "best" without printing it, where the room is short
 * @returns {import('react').ReactElement}
 */
export default function BestWord({ rating, testId, eventType, quiet = false }) {
  return (
    <>
      {quiet ? <span className="sr-only">best</span> : 'best'}
      {' '}
      <VerdictMark rating={rating} testId={testId} eventType={eventType} />
      {' '}
      <RatingText rating={rating} eventType={eventType} />
    </>
  );
}

BestWord.propTypes = {
  rating: PropTypes.number.isRequired,
  testId: PropTypes.string,
  eventType: PropTypes.string,
  quiet: PropTypes.bool,
};
