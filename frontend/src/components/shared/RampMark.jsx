import PropTypes from 'prop-types';
import VerdictMark from '../map/VerdictMark.jsx';
import { rampForKind } from '../../utils/kindRamp.js';
import { useTheme } from '../../hooks/useTheme.js';

/**
 * A rating's {@link VerdictMark} in its window kind's ramp colour, for a caller that has no ramp of its own. No kind
 * reads as sunrise or sunset.
 */
export default function RampMark({ rating, testId, eventType }) {
  const color = rampForKind(eventType, useTheme()).hex(rating);
  return <VerdictMark rating={rating} color={color} testId={testId} eventType={eventType} />;
}

RampMark.propTypes = { rating: PropTypes.number.isRequired, testId: PropTypes.string, eventType: PropTypes.string };
