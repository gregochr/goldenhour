import RatingMark from './RatingMark.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { MARK_KEY } from '../../utils/ratingFace.js';
import { rampFor } from '../../utils/scoreRamp.js';

/**
 * What the four marks mean, best first. Drawn in the desktop legend and the phone's Layers section, on a window that
 * speaks words only.
 *
 * @returns {import('react').ReactElement}
 */
export default function MarkKey() {
  const ramp = rampFor(useTheme());
  return (
    <div data-testid="wf-legend-marks" className="wf-legend-ground wf-legend-marks">
      {MARK_KEY.map(({ rating, label }) => (
        <span key={label} className="wf-legend-ground-item">
          <RatingMark rating={rating} words color={ramp.hex(rating)} />
          {label}
        </span>
      ))}
    </div>
  );
}
