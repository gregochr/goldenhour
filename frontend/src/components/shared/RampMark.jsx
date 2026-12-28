import PropTypes from 'prop-types';
import VerdictMark from '../map/VerdictMark.jsx';
import { rampFor } from '../../utils/scoreRamp.js';
import { useTheme } from '../../hooks/useTheme.js';

/**
 * A sunrise or sunset rating's {@link VerdictMark} in the theme's ramp colour, for a caller that has no ramp of its
 * own.
 */
export default function RampMark({ rating, testId }) {
  const color = rampFor(useTheme()).hex(rating);
  return <VerdictMark rating={rating} color={color} testId={testId} />;
}

RampMark.propTypes = { rating: PropTypes.number.isRequired, testId: PropTypes.string };
