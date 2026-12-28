import PropTypes from 'prop-types';
import RatingMark from '../map/RatingMark.jsx';
import RatingText from '../map/RatingText.jsx';
import { rampFor } from '../../utils/scoreRamp.js';
import { useTheme } from '../../hooks/useTheme.js';

/**
 * A sunrise or sunset rating outside the map: its word's mark and its word, held on one line. The visible words lead a
 * screen reader's, so a control around it keeps its visible text inside its name.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @returns {import('react').ReactElement}
 */
export default function MarkedRating({ rating }) {
  const color = rampFor(useTheme()).hex(rating);
  return (
    <span className="whitespace-nowrap" data-rating={rating}>
      <RatingMark rating={rating} words color={color} />
      {' '}
      <RatingText rating={rating} printedFirst />
    </span>
  );
}

MarkedRating.propTypes = { rating: PropTypes.number.isRequired };
