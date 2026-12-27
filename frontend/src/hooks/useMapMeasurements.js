import { useCallback, useEffect, useState } from 'react';

/**
 * The map view's layout measurements and the reach-rings switch: the phone place sheet's height, the
 * map pane's width and the rings toggle. Owns the state and the pane's
 * {@code ResizeObserver}; `MapView` keeps the pane ref (the camera and dismiss controllers share it).
 *
 * @param {object} params
 * @param {{current: HTMLElement|null}} params.mapPaneRef the map pane's root element ref
 * @param {boolean} params.hasPane whether the pane is mounted (a date and at least one location)
 * @returns {object} `placeSheetHeight` / `setPlaceSheetHeight` (the phone place sheet's first-view height,
 *   written by the sheet), `paneWidth` (px, 0 until measured), `ringsEnabled` (defaults true) and `toggleRings`.
 */
export function useMapMeasurements({ mapPaneRef, hasPane }) {
  /** The phone place sheet's first-view height, px (0 with no sheet up): the map's door fits and Ask's camera pad by it. */
  const [placeSheetHeight, setPlaceSheetHeight] = useState(0);
  // The map pane's width, from a ResizeObserver: the docked panel narrows the room the top-left group has beside the
  // top-right controls, and which side of that line the pane is on decides whether they stack.
  const [paneWidth, setPaneWidth] = useState(0);
  useEffect(() => {
    const pane = mapPaneRef.current;
    if (!hasPane || !pane) return undefined;
    setPaneWidth(pane.getBoundingClientRect().width);
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver((entries) => {
      const width = Array.isArray(entries) ? entries[entries.length - 1]?.contentRect?.width : undefined;
      if (width != null) setPaneWidth(width);
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [mapPaneRef, hasPane]);
  /**
   * The reach-rings toggle (map-tab-v2-plan.md §3 P8) — read by both {@code MapHeatLayer} (the
   * dashed canvas circles) and {@code MapLabels} (their duration/distance labels), so the two can
   * never disagree about whether rings are on. Defaults true; {@code MapLegendPanel} (P10) is the
   * first and only writer.
   */
  const [ringsEnabled, setRingsEnabled] = useState(true);
  const toggleRings = useCallback(() => setRingsEnabled((v) => !v), []);

  return {
    placeSheetHeight,
    setPlaceSheetHeight,
    paneWidth,
    ringsEnabled,
    toggleRings,
  };
}
