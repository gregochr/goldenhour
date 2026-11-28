import {
  useCallback, useEffect, useRef, useState,
} from 'react';

/**
 * A latitude and longitude's container pixel on a Leaflet map, kept current through pan, zoom and resize (the
 * docked place panel's selection ring; map-place-panel-plan.md section 6 #6).
 *
 * <p>The same rAF-guarded throttle/settle pair as `MapLabels` and the phone card's `paint`: `move zoom viewreset
 * resize` coalesce into one animation frame, `moveend zoomend` settle at once. A hidden shell pane still reports a
 * cached Leaflet size, so a container with no width is the one reliable "am I on screen" test, and it leaves the last
 * point alone rather than projecting against a stale box.
 *
 * @param {?object} map the Leaflet map
 * @param {?number} lat the point's latitude, or null for none
 * @param {?number} lon the point's longitude, or null for none
 * @returns {?{x: number, y: number}} the container pixel, or null until the first projection
 */
export function useMapPoint(map, lat, lon) {
  const [point, setPoint] = useState(null);
  const rafRef = useRef(0);
  const projectRef = useRef(null);

  const project = useCallback(() => {
    if (lat == null || lon == null || typeof map?.latLngToContainerPoint !== 'function') return;
    const container = map.getContainer?.();
    if (container && !container.offsetWidth) return;
    const next = map.latLngToContainerPoint([lat, lon]);
    setPoint((prev) => (prev && prev.x === next.x && prev.y === next.y ? prev : { x: next.x, y: next.y }));
  }, [map, lat, lon]);

  useEffect(() => { projectRef.current = project; }, [project]);
  const projectNow = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    projectRef.current?.();
  }, []);
  const projectSoon = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      projectRef.current?.();
    });
  }, []);

  // A new place, or a new map, projects at once.
  useEffect(() => { projectNow(); }, [project, projectNow]);

  useEffect(() => {
    if (typeof map?.on !== 'function') return undefined;
    map.on('move zoom viewreset resize', projectSoon);
    map.on('moveend zoomend', projectNow);
    return () => {
      map.off('move zoom viewreset resize', projectSoon);
      map.off('moveend zoomend', projectNow);
    };
  }, [map, projectSoon, projectNow]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  return point;
}
