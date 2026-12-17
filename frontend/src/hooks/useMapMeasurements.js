import { useCallback, useEffect, useState } from 'react';

/**
 * The map view's layout measurements and the reach-rings switch: the two bottom-left strips' own
 * measured heights, the map pane's width and the rings toggle. Owns the state and the pane's
 * {@code ResizeObserver}; `MapView` keeps the pane ref (the camera and dismiss controllers share it).
 *
 * @param {object} params
 * @param {{current: HTMLElement|null}} params.mapPaneRef the map pane's root element ref
 * @param {boolean} params.hasPane whether the pane is mounted (a date and at least one location)
 * @returns {object} `tideStripHeight` / `setTideStripHeight` (the desktop tide strip's measured height,
 *   `null` while it is not on screen; written from `MapTideStrip`'s `onHeightChange`),
 *   `paneWidth` (px, 0 until measured), `ringsEnabled` (defaults true) and `toggleRings`.
 */
export function useMapMeasurements({ mapPaneRef, hasPane }) {
  /**
   * The tide strip's own real, measured height (T7 follow-up, Codex P1) — written from
   * `MapTideStrip`'s `onHeightChange`, its `ResizeObserver` callback. `null` while the strip is not on screen. Exists ONLY to retrigger
   * `MapCallout`'s repaint when the strip's own rect changes (open ⇄ collapsed, or it appearing/
   * disappearing) — `MapCallout` treats the strip as one of its placement-band bars
   * (`BAND_BAR_SELECTOR`, T7) and re-measures it fresh off the DOM every time it repaints, but
   * nothing in that component's own trigger list ever fired on the strip's OWN resize, so the
   * card kept a stale band until an unrelated pan/zoom forced a re-measure. `MapView` is the one
   * place both components already meet, so it is the one place this can be wired without either
   * importing the other or a second `ResizeObserver` duplicating the one `MapTideStrip` already
   * runs. ⚠️ **Desktop/tablet-only since map-mobile-sheet-plan.md §3 M3 task 5** — the phone's own
   * `<MapTideStrip>` mount (T7 #16) is retired; its content is the peek sheet's Tide section
   * instead, which reads no live-measured height at all (the sheet publishes a fixed `--psh`,
   * §5 D-7). The desktop/tablet mount nested in `.wf-map-chrome-bl` is therefore the ONLY caller
   * left that ever sets this state.
   */
  const [tideStripHeight, setTideStripHeight] = useState(null);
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
    tideStripHeight,
    setTideStripHeight,
    paneWidth,
    ringsEnabled,
    toggleRings,
  };
}
