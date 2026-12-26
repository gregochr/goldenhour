import { useEffect } from 'react';
import { useMap } from 'react-leaflet';

/** Set on the container while the last thing the reader did was press a pointer on it; the stylesheet draws no ring then. */
const BY_POINTER = 'data-by-pointer';

/**
 * Names Leaflet's own container, and says when a pointer focused it. It takes focus (the arrows pan it, and focus lands
 * on it when a label under it goes away), and Leaflet gives it no name; `MapContainer` passes no ARIA attributes
 * through, so they are set on the node. Leaflet focuses the container from script on a mouse press, which a browser may
 * count as `:focus-visible`: the mark keeps the ring for keyboard use.
 *
 * @returns {null} draws nothing
 */
export default function MapName() {
  const map = useMap();
  useEffect(() => {
    const node = map.getContainer?.();
    if (!node?.addEventListener) return undefined;
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', 'Map');
    const byPointer = () => node.setAttribute(BY_POINTER, '');
    const byKey = () => node.removeAttribute(BY_POINTER);
    node.addEventListener('pointerdown', byPointer, true);
    window.addEventListener('keydown', byKey, true);
    return () => {
      node.removeEventListener('pointerdown', byPointer, true);
      window.removeEventListener('keydown', byKey, true);
    };
  }, [map]);
  return null;
}
