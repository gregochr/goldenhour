import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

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
 *   `topicStripHeight` / `setTopicStripHeight` (the four-day strip's, the same precedent), `paneWidth`
 *   (px, 0 until measured), `ringsEnabled` (defaults true) and `toggleRings`.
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
  /**
   * The four-day hot-topics strip's own measured height (hot-topics-by-day-plan §3 M2), written from
   * {@code MapTopicStrip}'s {@code onHeightChange}: the {@code tideStripHeight} precedent, for the same
   * reason. {@code MapCallout} treats the strip as a placement-band bar and re-measures it off the DOM,
   * but nothing in its trigger list noticed the strip opening or collapsing, so this value's identity
   * changing is the repaint trigger. {@code null} while the strip is not on screen.
   */
  const [topicStripHeight, setTopicStripHeight] = useState(null);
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
    topicStripHeight,
    setTopicStripHeight,
    paneWidth,
    ringsEnabled,
    toggleRings,
  };
}

/**
 * The counts footer clears the bottom-left stack (the four-day strip and/or the desktop tide strip),
 * and only where it would otherwise sit across it. It is centred, so on a wide frame it is nowhere
 * near the stack (440px at the left) and must not move at all; on a narrower frame their horizontal
 * spans meet, and it lifts by exactly the stack's height (topic strip + tide strip + the gap between
 * them, never the legend chip above). With no overlap this is null and the footer sits at its 8px
 * base. Measured, because no class can know. Only the horizontal span is compared, and the footer's
 * own `bottom` does not change it, so measuring lifted or unlifted gives the same answer: no
 * oscillation.
 *
 * @param {object} params
 * @param {{current: HTMLElement|null}} params.mapPaneRef the map pane's root element ref
 * @param {boolean} params.isMobile phone layout (the footer is clipped away there; nothing to measure)
 * @param {boolean} params.heatOffered whether the heat layer is offered (re-measure trigger)
 * @param {boolean} params.topicStripMounted whether the four-day strip is mounted (re-measure trigger)
 * @param {number|null} params.topicStripHeight the four-day strip's measured height (re-measure trigger)
 * @param {number|null} params.tideStripHeight the tide strip's measured height (re-measure trigger)
 * @returns {number|null} the lift in px (`bottom` for the footer), or `null` for none
 */
export function useFooterLift({
  mapPaneRef, isMobile, heatOffered, topicStripMounted, topicStripHeight, tideStripHeight,
}) {
  const [footerLift, setFooterLift] = useState(null);
  // A layout effect, so a lift is applied before paint: no frame of the footer sitting over the strip.
  useLayoutEffect(() => {
    const pane = mapPaneRef.current;
    if (isMobile || !pane) {
      // Nothing to clear (the phone clips the footer away): the one-shot reset of a stale measurement.
      setFooterLift(null);
      return undefined;
    }
    const measure = () => {
      const footer = pane.querySelector('[data-testid="wf-map-counts-footer"]');
      const strips = ['wf-topic-strip', 'wf-tide-strip']
        .map((id) => pane.querySelector(`[data-testid="${id}"]`))
        .filter(Boolean);
      let next = null;
      if (footer && strips.length > 0) {
        const f = footer.getBoundingClientRect();
        // The stack's horizontal span is the union of the mounted strips that have a real width.
        let left = Infinity;
        let right = -Infinity;
        for (const el of strips) {
          const r = el.getBoundingClientRect();
          if (r.width <= 1) continue;
          left = Math.min(left, r.left);
          right = Math.max(right, r.right);
        }
        if (f.left < right && f.right > left) {
          const gap = 6;
          const height = strips.reduce((sum, el) => sum + el.offsetHeight, 0);
          next = Math.round(height + (strips.length > 1 ? gap : 0)) + 16;
        }
      }
      setFooterLift((prev) => (prev === next ? prev : next));
    };
    measure();
    window.addEventListener('resize', measure);
    let observer = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(measure);
      observer.observe(pane);
      for (const id of ['wf-map-counts-footer', 'wf-topic-strip', 'wf-tide-strip']) {
        const el = pane.querySelector(`[data-testid="${id}"]`);
        if (el) observer.observe(el);
      }
    }
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [mapPaneRef, isMobile, heatOffered, topicStripMounted, topicStripHeight, tideStripHeight]);
  return footerLift;
}
