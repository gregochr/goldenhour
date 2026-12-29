import PropTypes from 'prop-types';
import VerdictMark from './VerdictMark.jsx';
import RatingText from '../map/RatingText.jsx';

/**
 * A sunrise or sunset rating outside the map: its word's mark and its word, held on one line. The visible words lead a
 * screen reader's, so a control around it keeps its visible text inside its name.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @returns {import('react').ReactElement}
 */
export default function MarkedRating({ rating }) {
  return (
    <span className="whitespace-nowrap" data-rating={rating}>
      <VerdictMark rating={rating} />
      {' '}
      <RatingText rating={rating} printedFirst />
    </span>
  );
}

MarkedRating.propTypes = { rating: PropTypes.number.isRequired };
