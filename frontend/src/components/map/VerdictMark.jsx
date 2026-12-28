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
 * The shape of a rating's word, on a window that speaks words; a past window keeps its caller's plain swatch.
 * Decorative: every caller says the rating in words beside it.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @param {string} props.color the ramp's colour for the rating ({@code rampForKind})
 * @param {string} [props.testId]
 * @param {string} [props.eventType] the window's kind, for {@code usesStandout}
 * @returns {import('react').ReactElement}
 */
export default function VerdictMark({
  rating, color, testId, eventType,
}) {
  const { mark } = ratingFace(rating, true, eventType);
  return (
    <svg data-testid={testId} className="wf-rmark" data-mark={mark} viewBox="0 0 10 10" style={{ color }} aria-hidden="true">
      {SHAPES[mark]}
    </svg>
  );
}

VerdictMark.propTypes = {
  rating: PropTypes.number.isRequired,
  color: PropTypes.string.isRequired,
  testId: PropTypes.string,
  eventType: PropTypes.string,
};
