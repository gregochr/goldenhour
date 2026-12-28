import PropTypes from 'prop-types';
import VerdictMark from './VerdictMark.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { markKeyFor } from '../../utils/ratingFace.js';
import { rampForKind } from '../../utils/kindRamp.js';

/**
 * What the marks mean, best first, in the colours of the window on screen. Drawn in the desktop legend and the phone's
 * Layers section, on a window that speaks words only.
 *
 * @param {object} props
 * @param {string} [props.eventType] the window on screen's kind
 * @returns {import('react').ReactElement}
 */
export default function MarkKey({ eventType }) {
  const ramp = rampForKind(eventType, useTheme());
  return (
    <div data-testid="wf-legend-marks" className="wf-legend-ground wf-legend-marks">
      {markKeyFor(eventType).map(({ rating, label }) => (
        <span key={label} className="wf-legend-ground-item">
          <VerdictMark rating={rating} color={ramp.hex(rating)} eventType={eventType} />
          {label}
        </span>
      ))}
    </div>
  );
}

MarkKey.propTypes = { eventType: PropTypes.string };
