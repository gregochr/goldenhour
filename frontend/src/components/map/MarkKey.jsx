import VerdictMark from '../shared/VerdictMark.jsx';
import { MARK_KEY } from '../../utils/ratingFace.js';

/**
 * What the four marks mean, best first. Drawn in the desktop legend and the phone's Layers section, on a window that
 * speaks words only.
 *
 * @returns {import('react').ReactElement}
 */
export default function MarkKey() {
  return (
    <div data-testid="wf-legend-marks" className="wf-legend-ground wf-legend-marks">
      {MARK_KEY.map(({ rating, label }) => (
        <span key={label} className="wf-legend-ground-item">
          <VerdictMark rating={rating} />
          {label}
        </span>
      ))}
    </div>
  );
}
