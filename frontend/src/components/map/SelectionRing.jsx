import PropTypes from 'prop-types';

/**
 * The ring around the selected place, drawn on the map for both place cards. It is decoration: the card names the place.
 *
 * @param {object} props
 * @param {?{x: number, y: number}} props.point the place in the map's pixels ({@code useMapPoint}); null hides the ring
 * @param {string} [props.className] the ring's classes
 */
export default function SelectionRing({ point, className = 'wf-selmk' }) {
  return (
    <span
      className={className}
      aria-hidden="true"
      data-testid="map-selection-ring"
      style={point ? { left: `${point.x}px`, top: `${point.y}px` } : { display: 'none' }}
    />
  );
}

SelectionRing.propTypes = {
  point: PropTypes.shape({ x: PropTypes.number, y: PropTypes.number }),
  className: PropTypes.string,
};
