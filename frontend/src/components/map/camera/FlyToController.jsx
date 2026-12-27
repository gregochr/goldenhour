import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';
import { containerIsUnsized, holdUntilResize, panelPx, VIEW_FRAMED_EVENT } from './cameraGeometry.js';

/**
 * Programmatically flies the map to a target lat/lon when `target` changes.
 *
 * <p>`active` is the shell showing this pane (`panelShown`): the pane is only hidden between visits, so
 * Leaflet keeps a cached 0x0 size and a move made now computes against it. A target set while hidden is
 * held and flies once, on becoming active. `invalidateSize` may pan from that stale size; harmless, the
 * absolute fly that follows overrides it.
 */
export default function FlyToController({
  target, active = true, onProgrammaticMove = undefined, placePanelOpen = false, onFlightChange = undefined,
}) {
  const map = useMap();
  const applied = useRef(null);
  // Bumped by Leaflet's own `resize` while a fly is held at 0x0 (see `HeatBoundsController`'s `sizeTick`).
  const [sizeTick, setSizeTick] = useState(0);
  useEffect(() => {
    if (!active || !target || applied.current === target) return undefined;
    // Held, not spent: `applied` is left alone so the fly replays once the box is real.
    if (containerIsUnsized(map)) return holdUntilResize(map, setSizeTick);
    applied.current = target;
    onProgrammaticMove?.();
    map.invalidateSize?.({ animate: false });
    const zoom = Math.max(map.getZoom(), 11);
    let destination = [target.lat, target.lon];
    // With the docked place panel up, "centred" would put the place at (or under) its edge on a modest map: fly so the
    // place lands at the centre of what the panel leaves clear, i.e. aim half the panel's width to its right.
    if (panelPx(map, placePanelOpen) > 0 && typeof map.project === 'function' && typeof map.unproject === 'function') {
      const pixel = map.project(destination, zoom);
      destination = map.unproject([pixel.x + panelPx(map, placePanelOpen) / 2, pixel.y], zoom);
    }
    // The panel's own pan waits while this fly moves the camera, and runs after its `moveend` if it is still needed.
    if (onFlightChange) {
      onFlightChange(true);
      if (typeof map.once === 'function') map.once('moveend', () => onFlightChange(false));
      else onFlightChange(false);
    }
    map.flyTo(destination, zoom);
    map.fire?.(VIEW_FRAMED_EVENT);
    return undefined;
    // `onProgrammaticMove` is a fresh closure each render; the applied ref is the once-only guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, map, active, sizeTick]);
  return null;
}

FlyToController.propTypes = {
  target: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
  active: PropTypes.bool,
  onProgrammaticMove: PropTypes.func,
  placePanelOpen: PropTypes.bool,
  onFlightChange: PropTypes.func,
};
