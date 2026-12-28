import PropTypes from 'prop-types';
import { ratingFace } from '../../utils/ratingFace.js';

/**
 * The four shapes, in a 10 by 10 box. Each differs in outline as well as colour (R16), and none is a star: ★ already
 * means "best" on the map. "Maybe" is a half-filled circle, so it is neither the filled "Worth it" nor the hollow
 * ring of a place with no rating.
 */
const SHAPES = Object.freeze({
  standout: <path className="wf-rmark-solid" d="M5 .6 9.4 5 5 9.4.6 5Z" />,
  'worth-it': <circle className="wf-rmark-solid" cx="5" cy="5" r="4" />,
  maybe: (
    <>
      <circle className="wf-rmark-under" cx="5" cy="5" r="3.8" />
      <circle className="wf-rmark-ring" cx="5" cy="5" r="3.8" />
      <path d="M5 1.2a3.8 3.8 0 0 0 0 7.6Z" />
    </>
  ),
  poor: <rect className="wf-rmark-solid" x=".6" y="3.4" width="8.8" height="3.2" rx="1" />,
});

/**
 * The colour mark beside a rating. A window that speaks words draws the word's shape; a night or a past window
 * draws the plain swatch it always has. Decorative: every caller says the rating in words or stars beside it.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @param {boolean} props.words {@code speaksWords} of the window
 * @param {string} props.color the ramp's colour for the rating
 * @param {string} [props.swatchClass] the class of the plain swatch
 * @param {string} [props.testId]
 * @returns {import('react').ReactElement}
 */
export default function RatingMark({
  rating, words, color, swatchClass, testId,
}) {
  if (!words) return <i aria-hidden="true" data-testid={testId} className={swatchClass} style={{ background: color }} />;
  const { mark } = ratingFace(rating, true);
  return (
    <svg data-testid={testId} className="wf-rmark" data-mark={mark} viewBox="0 0 10 10" style={{ color }} aria-hidden="true">
      {SHAPES[mark]}
    </svg>
  );
}

RatingMark.propTypes = {
  rating: PropTypes.number.isRequired,
  words: PropTypes.bool.isRequired,
  color: PropTypes.string.isRequired,
  swatchClass: PropTypes.string,
  testId: PropTypes.string,
};
