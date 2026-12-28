import PropTypes from 'prop-types';
import { rampFor } from '../../../utils/scoreRamp.js';
import { useTheme } from '../../../hooks/useTheme.js';
import { verdictWord } from '../../../utils/verdictWord.js';
import { readableInkOn } from '../../../utils/windowFirstSpots.js';

/**
 * The map's rating pill: the star, or in words the verdict, on the ramp in a readable ink.
 *
 * <p>Its own module because Plan a shoot draws it too: from `PlaceVerdict` it would bring the map's marks, whose
 * styles load only with the map, into a chunk outside it.
 */
export default function RatingPill({ rating, words = false }) {
  const fill = rampFor(useTheme()).hex(rating);
  return (
    <span className="wf-callout-verdict-score" style={{ background: fill, color: readableInkOn(fill) }}>
      {words ? verdictWord(rating) : `${rating}★`}
    </span>
  );
}

RatingPill.propTypes = { rating: PropTypes.number.isRequired, words: PropTypes.bool };
