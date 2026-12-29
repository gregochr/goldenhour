import PropTypes from 'prop-types';
import { ratingFace } from '../../utils/ratingFace.js';

/**
 * The small mark of a rating's word, on a window that speaks words: a 1rem box whose shape and fixed colour are the
 * word's (CSS {@code .wf-rmark}, lit-end-labels-plan.md); a night or a past window keeps its caller's plain swatch.
 * Decorative: every caller says the rating in words beside it.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @param {string} [props.testId]
 * @returns {import('react').ReactElement}
 */
export default function VerdictMark({ rating, testId }) {
  const { mark } = ratingFace(rating, true);
  return <span data-testid={testId} className="wf-rmark" data-mark={mark} aria-hidden="true" />;
}

VerdictMark.propTypes = {
  rating: PropTypes.number.isRequired,
  testId: PropTypes.string,
};
