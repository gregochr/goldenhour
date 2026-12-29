import PropTypes from 'prop-types';
import { ratingFace } from '../../utils/ratingFace.js';
import { NIGHT_TYPE } from '../../utils/askNights.js';

/**
 * The small mark of a rating's word, on a window that speaks words: a 1rem box whose shape and fixed colour are the
 * word's (CSS {@code .wf-rmark}, lit-end-labels-plan.md and verdict-green-plan.md), the aurora's greens on an aurora
 * night; a past window keeps its caller's plain swatch.
 * Decorative: every caller says the rating in words beside it.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @param {string} [props.testId]
 * @param {string} [props.eventType] the window's kind: an astro 5 is not a Standout, and aurora has its own greens. Every caller
 *   that can show a night passes it
 * @returns {import('react').ReactElement}
 */
export default function VerdictMark({ rating, testId, eventType }) {
  const { mark } = ratingFace(rating, true, eventType);
  const night = eventType === NIGHT_TYPE.AURORA ? 'aurora' : undefined;
  return <span data-testid={testId} className="wf-rmark" data-mark={mark} data-night={night} aria-hidden="true" />;
}

VerdictMark.propTypes = {
  rating: PropTypes.number.isRequired,
  testId: PropTypes.string,
  eventType: PropTypes.string,
};

/** The mark of a rated Poor, for a place the weather ruled out, which has no rating to draw it from. Decorative. */
export function RuledOutMark() {
  return <span className="wf-rmark" data-mark="poor" aria-hidden="true" />;
}
