import { useState } from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { ringPaneFor } from '../../utils/selectionRingPane.js';

/**
 * The ring around the selected place, drawn on the map for both place cards. It is decoration: the card names the place.
 *
 * <p>It paints into its own Leaflet pane under the label layer, so it never covers a name. A pane rides the map's own
 * pan, so the ring is placed at the point's layer pixel ({@code layer}); a map without panes draws it in place at the
 * container pixel.
 *
 * @param {object} props
 * @param {?object} [props.map] the Leaflet map
 * @param {?{x: number, y: number, layer: ?{x: number, y: number}}} props.point the place's pixels
 *   ({@code useMapPoint}); null hides the ring
 * @param {string} [props.className] the ring's classes
 */
export default function SelectionRing({ map = null, point, className = 'wf-selmk' }) {
  const [pane] = useState(() => ringPaneFor(map));
  const at = point && pane ? point.layer ?? point : point;
  const ring = (
    <span
      className={className}
      aria-hidden="true"
      data-testid="map-selection-ring"
      style={at ? { left: `${at.x}px`, top: `${at.y}px` } : { display: 'none' }}
    />
  );
  return pane ? createPortal(ring, pane) : ring;
}

SelectionRing.propTypes = {
  map: PropTypes.object,
  point: PropTypes.shape({
    x: PropTypes.number,
    y: PropTypes.number,
    layer: PropTypes.shape({ x: PropTypes.number, y: PropTypes.number }),
  }),
  className: PropTypes.string,
};
