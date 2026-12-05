import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { useMap, useMapEvents } from 'react-leaflet';

/**
 * Invisible component that reports the map's viewport as `[south, west, north, east]`.
 *
 * <p>Mounted only where the viewport is read (the tide strip's in-view coastal count).
 */
export default function BoundsTracker({ onBounds }) {
  const map = useMap();
  // The initial read, before any pan or zoom has fired. Guarded because the test harness stubs
  // `useMap` with the two methods it needs and no more.
  useEffect(() => {
    const bounds = map?.getBounds?.();
    if (bounds) onBounds(bounds);
  }, [map, onBounds]);
  useMapEvents({
    moveend: (e) => onBounds(e.target.getBounds()),
    zoomend: (e) => onBounds(e.target.getBounds()),
  });
  return null;
}

BoundsTracker.propTypes = {
  onBounds: PropTypes.func.isRequired,
};
