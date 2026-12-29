import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import { flushSync } from 'react-dom';
import L from 'leaflet';
import { pxPerKmAtHome } from '../../utils/reachRings.js';
import { buildLabelFrame } from '../../utils/mapLabelLayout.js';
import { collectObstacles, placeLabelFrame } from '../../utils/mapLabelPlacement.js';

/**
 * The hooks `MapLabels` calls, one per stage of the label layer's life (code-quality-plan.md §4.1). Each is
 * called from the component in the order its code used to run inline, so hook order, dependency lists and
 * effect timing are what they were.
 */

/**
 * The pane the label layer paints into, and its stacking order.
 *
 * <p>⚠️ 650, NOT the bundle's own 420 (PR #733 review — a confirmed finding, not a typo). The design bundle's
 * z-ladder sat below Leaflet's built-in overlay (400) and marker (600) panes' neighbours; 650 clears the
 * marker pane (600) while staying below its popup pane (700) and every chrome chip (1100+).
 */
const LABEL_PANE = 'wf-labels';
const LABEL_PANE_Z = 650;
// Tailwind's `visibility: hidden`, put on the pane (not React-managed) between the first off-zoom `zoom` and `zoomend`.
const GESTURE_HIDE_CLASS = 'invisible';

/**
 * The Leaflet pane the layer portals into, created once (or found, when another layer already made it).
 *
 * @param {?object} map the Leaflet map
 * @returns {?Element} the pane, or null without a map that can create one
 */
export function useLabelPane(map) {
  const [pane] = useState(() => {
    if (!map?.createPane) return null;
    const el = map.getPane?.(LABEL_PANE) || map.createPane(LABEL_PANE);
    if (el?.style) {
      el.style.zIndex = String(LABEL_PANE_Z);
      // Labels are annotations on the field — the click belongs to the map/chip beneath, never the layer as a
      // whole (mirrors `MapHeatLayer`'s identical pane-level rule).
      el.style.pointerEvents = 'none';
    }
    return el || null;
  });
  return pane;
}

/**
 * Every ref the layer holds, and the callback ref for its root.
 *
 * <p>⚠️ BLOCKING fix (map-tab-v2-plan.md §3 P9 browser verification): a chip click reached `onSelect`, but the
 * selection was wiped on the SAME click: the chip is a plain HTML button inside a Leaflet pane, so the click
 * kept bubbling into Leaflet's own container listener and fired the MAP's background-click handler right
 * after React's. A React `stopPropagation` fires too late (React's dispatch runs AFTER Leaflet's native
 * container listener), so `L.DomEvent.disableClickPropagation` is applied to the layer ROOT once, via a
 * callback ref (fires exactly on attach, not every render).
 *
 * @returns {object} the refs, {@code setRootRef}, and the paint bookkeeping refs
 */
function useLabelRefs() {
  const rootRef = useRef(null);
  const setRootRef = useCallback((node) => {
    rootRef.current = node;
    if (node && L?.DomEvent?.disableClickPropagation) L.DomEvent.disableClickPropagation(node);
  }, []);
  const homeRef = useRef(null);
  const ringRefs = useRef(new Map());
  const regionRefs = useRef(new Map());
  const chipRefs = useRef(new Map());
  const seasRefs = useRef(new Map());
  // Separate from `chipRefs` (keyed by bare name): a stood label must never be found by a chip lookup.
  const stoodRefs = useRef(new Map());
  // The badges alone, by place name: read only to hand focus on, never measured (their size is arithmetic).
  const aloneRefs = useRef(new Map());
  // P4c / F18 (owner decision D7): the zoom of the last paint, null until the first. Labels are positioned in
  // layer pixels inside `_mapPane`, which Leaflet translates during a drag, so a pure pan needs no paint at
  // all; they re-place at `moveend`.
  const paintedZoomRef = useRef(null);
  const originRef = useRef(null);
  return {
    rootRef, attachRoot: setRootRef, homeRef, ringRefs, regionRefs, chipRefs, seasRefs, stoodRefs, aloneRefs, paintedZoomRef, originRef,
  };
}

/**
 * One measure-and-paint pass: projects the current window's candidates and stores them as the frame. Never
 * touches the DOM beyond `map.*` reads, so it is safe to call from the rAF-throttled and immediate repaints.
 *
 * @param {object} args the map, the label props the frame reads, {@code setFrame}, and the two paint refs
 * @returns {Function} the paint callback; its identity moves with any input
 */
function useLabelPaint(args) {
  const {
    map, spots, standRegions, stoodPlaces, homeCoords, rings, reachMeasured, selectedName, bigSeasChips,
    warnCovered, setFrame, nodes, markOnlySpots,
  } = args;
  const { paintedZoomRef, originRef } = nodes;
  return useCallback(() => {
    if (typeof map?.getSize !== 'function') return;
    const container = map.getContainer?.();
    // Same guard `MapHeatLayer`'s `measureMap` uses: a hidden shell panel still reports a cached Leaflet size, so this
    // is the only reliable "am I actually on screen" check.
    if (container && !container.offsetWidth) return;
    const size = map.getSize();
    const width = size.x;
    const height = size.y;
    if (!(width > 20) || !(height > 20)) return;
    const zoom = map.getZoom();
    paintedZoomRef.current = zoom;
    // The origin these container coordinates are glued to (see the glue effect); never re-read live.
    originRef.current = typeof map.containerPointToLayerPoint === 'function'
      ? map.containerPointToLayerPoint([0, 0])
      : null;
    setFrame(buildLabelFrame({
      width,
      height,
      zoom,
      spots,
      selectedName,
      bigSeasChips,
      standRegions,
      homeCoords,
      rings,
      reachMeasured,
      stoodPlaces,
      warnCovered,
      markOnlySpots,
      toPoint: (latLng) => map.latLngToContainerPoint(latLng),
      getBounds: typeof map.getBounds === 'function' ? () => map.getBounds() : null,
      // Measured at HOME's own latitude, never the viewport centre's, so a ring's LABEL never drifts off its
      // own circle as the reader pans.
      pxPerKm: () => pxPerKmAtHome(map, homeCoords),
    }));
  }, [map, spots, standRegions, stoodPlaces, homeCoords, rings, reachMeasured, selectedName, bigSeasChips,
    warnCovered, markOnlySpots, setFrame, paintedZoomRef, originRef]);
}

/**
 * A count that moves each time web fonts finish loading (0 and still where the page has no font loading API, as in
 * jsdom). A label's width is its text in Figtree, and a weight is fetched only when some text first asks for it:
 * `document.fonts.status` already reads `loaded` before any 500 or 700 label exists, so the label layer listens for
 * every later load and measures again.
 */
function useFontLoads() {
  const [loads, setLoads] = useState(0);
  useEffect(() => {
    const fonts = globalThis.document?.fonts;
    if (!fonts) return undefined;
    let live = true;
    const bump = () => { if (live) setLoads((n) => n + 1); };
    fonts.addEventListener?.('loadingdone', bump);
    // A load already under way when this mounts may end without a further `loadingdone` reaching the listener.
    if (fonts.status !== 'loaded') void fonts.ready.then(bump);
    return () => {
      live = false;
      fonts.removeEventListener?.('loadingdone', bump);
    };
  }, []);
  return loads;
}

/**
 * The rAF-guarded throttle/settle pair, mirroring the heat field's own (`useHeatCanvas.js`, with its settle rule in
 * `useHeatGesture.js`) — "never their own listener storm"
 * (map-tab-v2-plan.md §3 P8) — and the repaint that follows every input the map's own events cannot see.
 *
 * @param {object} args the map, the pane, the paint callback, the painted-zoom ref and the repaint keys
 */
function useLabelRepaint(args) {
  const {
    map, pane, paint, nodes, bottomInset, chromeKey, starKey, plannedKey, warnRegions, words,
    eventType,
  } = args;
  const fontLoads = useFontLoads();
  const { paintedZoomRef } = nodes;
  const paintRef = useRef(paint);
  useLayoutEffect(() => { paintRef.current = paint; }, [paint]);
  const rafRef = useRef(0);
  const repaintNow = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    paintRef.current();
  }, []);
  const repaint = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      paintRef.current();
    });
  }, []);

  useEffect(() => {
    if (typeof map?.on !== 'function') return undefined;
    // Before any paint, today's throttled repaint. After one, a pure-pan `move` is skipped. A pinch (`zoom`
    // carrying `pinch`) hides the layer's pane until the settle: text cannot be CSS-scaled and a per-frame
    // repaint costs ~14 ms at 390 px. A fly frame or any other off-zoom `zoom` keeps the throttled repaint, so
    // nothing can be left hidden by a cancelled animation. Wheel/button zoom fire only `zoomend`/`moveend`.
    const onMove = (e) => { if (paintedZoomRef.current == null || e?.flyTo) repaint(); };
    const onZoom = (e) => {
      if (paintedZoomRef.current == null) { repaint(); return; }
      if (e?.pinch) pane?.classList.add(GESTURE_HIDE_CLASS);
      else if (e?.flyTo || map.getZoom() !== paintedZoomRef.current) repaint();
    };
    const settle = () => {
      if (pane?.classList.contains(GESTURE_HIDE_CLASS)) {
        // Place synchronously, then unhide: the pane must never show the old placements at the new zoom.
        flushSync(() => repaintNow());
        pane.classList.remove(GESTURE_HIDE_CLASS);
        return;
      }
      repaintNow();
    };
    map.on('move', onMove);
    map.on('zoom', onZoom);
    map.on('viewreset resize', repaint);
    map.on('moveend zoomend', settle);
    return () => {
      map.off('move', onMove);
      map.off('zoom', onZoom);
      map.off('viewreset resize', repaint);
      map.off('moveend zoomend', settle);
      pane?.classList.remove(GESTURE_HIDE_CLASS);
    };
  }, [map, pane, repaint, repaintNow, paintedZoomRef]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  // Repaints whenever an input the map's own events cannot see changes: `paint`'s identity moves with the pool,
  // home, the selection and the rings toggle, and `paintRef` is already pointed at the fresh closure by the
  // layout effect above. `repaintNow` rather than a bare call so a frame the throttle owes is not doubled.
  // `starKey`: the bookmark mark widens a chip, so bookmarking a place must produce a new frame to re-measure.
  // `warnRegions`: a region label's warning lines change its box, so they too produce a new frame.
  // `plannedKey`: the ✓ widens a chip as the bookmark mark does.
  // `words`, `eventType` and `fontLoads`: a label's width depends on its rating's style (mark shape, 700 weight, and
  // whether a 5 on this kind of window is a Standout) and on the font.
  useEffect(() => { repaintNow(); },
    [paint, repaintNow, bottomInset, chromeKey, starKey, plannedKey, warnRegions, words, eventType, fontLoads]);
}

/**
 * The measure-then-place pass. Keyed on the `frame` OBJECT's identity: a repaint that produced an
 * identical-looking frame still gets a fresh object, so this always re-measures after a real paint and never
 * after a render the frame itself did not cause (e.g. a hover-only state update). A LAYOUT effect, so the
 * off-screen measuring pass is never painted.
 *
 * @param {object} args the frame, the placement and its setter, the map, the refs and the placement inputs
 */
function useLabelPlacement(args) {
  const {
    frame, placement, setPlacement, map, nodes, bottomInset, pillClearance, selectedName,
  } = args;
  useLayoutEffect(() => {
    if (!frame || placement?.frame === frame) return;
    const { placed, compact } = placeLabelFrame({
      frame,
      refs: nodes,
      selectedName,
      seedFor: () => collectObstacles(map, bottomInset, pillClearance),
    });
    // A setState in an effect, and it is the case the rule's own escape hatch is for: this is a MEASUREMENT. A
    // label's box is its text in a font the browser may still be swapping, so it cannot be computed from props.
    // The write is idempotent and bounded by the guard above (once per genuinely new `frame`).
    setPlacement({ frame, placed, compact });
    // `placement` is read only as the guard on its own write (above) — listing it here would make
    // this effect re-run on the write it just made. `frame` is the identity that actually decides
    // whether there is new work, and it IS in the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, map]);
}

/**
 * Glues the layer to the container origin: runs after every render, which costs nothing extra because
 * `setPosition` is a no-op write when the offset has not moved.
 *
 * @param {?object} map the Leaflet map
 * @param {object} nodes the layer's refs: the root and the origin captured at the last paint
 */
function useLabelGlue(map, nodes) {
  const { rootRef, originRef } = nodes;
  useEffect(() => {
    if (!rootRef.current || typeof map?.containerPointToLayerPoint !== 'function') return;
    // From the origin captured at the last paint, not a live read: a render with no paint (hover, a parent
    // re-render) mid-pan would otherwise re-glue the root to the moved pane while the labels still hold the
    // last paint's container coordinates.
    L.DomUtil?.setPosition?.(rootRef.current, originRef.current ?? map.containerPointToLayerPoint([0, 0]));
  });
}

/**
 * The hover tooltips: the four handlers, and the spot and big-seas item the cards describe.
 *
 * <p>The tooltip is positioned by `useChipTipPosition` (a ref + CSS transform, rAF-throttled), never by state:
 * a pointer move must not render this layer (performance review F21).
 *
 * <p>⚠️ Only a real mouse hovers. A tap on a touch screen makes the browser emit compatibility mouse events with
 * no matching leave until the next tap elsewhere, so a tooltip opened by a tap stuck on top of the callout the
 * same tap opened. Pointer events say what the pointer is, so touch never reaches the tooltip at all.
 *
 * <p>The spot is resolved from {@code hoverName} on every render, off the LIVE pool, and only while this layer
 * still mounts that name's chip ({@code frame.chips} or the fallbacks): a window step can unmount a chip whose
 * location never left {@code spots}, and a REMOVED node gets no {@code mouseleave} in any browser (measured),
 * so the card would hang over nothing. A hover whose chip has gone is forgotten, not merely hidden, by the
 * guarded setState below (React's "storing information from previous renders" idiom).
 *
 * @param {object} args the frame, the live pool, the two hover states and setters, and the tip position hook
 * @returns {object} {@code hover}, {@code hoverSeas}, {@code showTip}, {@code showSeasTip}, {@code moveTip},
 *   {@code hideTip}
 */
export function useLabelHover(args) {
  const {
    frame, spots, hoverName, hoverSeasId, setHoverName, setHoverSeasId, tip,
  } = args;
  const { place: placeTip, move: moveTipPos, refresh: refreshTip } = tip;
  const showTip = useCallback((name, event) => {
    if (event.pointerType !== 'mouse') return;
    setHoverSeasId(null);
    setHoverName(name);
    placeTip(event);
  }, [placeTip, setHoverSeasId, setHoverName]);
  const showSeasTip = useCallback((locationId, event) => {
    if (event.pointerType !== 'mouse') return;
    setHoverName(null);
    setHoverSeasId(locationId);
    placeTip(event);
  }, [placeTip, setHoverName, setHoverSeasId]);
  const moveTip = useCallback((event) => {
    if (event.pointerType === 'mouse') moveTipPos(event);
  }, [moveTipPos]);
  const hideTip = useCallback(() => {
    setHoverName(null);
    setHoverSeasId(null);
  }, [setHoverName, setHoverSeasId]);

  // A pick has no tooltip (it would speak for the window on screen): a chip that BECOMES one under a resting
  // pointer — an answer landing — is forgotten like one that unmounted.
  const hoverSpot = (hoverName != null && frame && [...frame.chips, ...frame.fallbackChips].some(({ spot }) => spot.name === hoverName))
    ? (spots.find((spot) => spot.name === hoverName) ?? null)
    : null;
  const hover = hoverSpot?.askPick ? null : hoverSpot;
  if (hoverName != null && hover == null) setHoverName(null);
  // A big-seas chip's card, resolved off the LIVE chips the layer mounts and forgotten once its chip has gone.
  const hoverSeas = hoverSeasId == null
    ? null
    : (frame?.bigSeasItems.find((it) => it.locationId === hoverSeasId) ?? null);
  if (hoverSeasId != null && hoverSeas == null) setHoverSeasId(null);
  // A swap from chip A to chip B can batch into one render that REUSES the tooltip node, so `place` clamped
  // against A's width. Re-place once B's content is committed and measurable.
  useLayoutEffect(() => { refreshTip(); }, [hoverName, hoverSeasId, refreshTip]);
  return {
    hover, hoverSeas, showTip, showSeasTip, moveTip, hideTip,
  };
}

/**
 * The label layer's whole engine, called in the order its code used to run inline: the refs, then the paint, the
 * repaint cadence, the measure-then-place pass and the glue to the container origin. Its effects therefore
 * register in the order they always did.
 *
 * @param {object} args the map, the pane, the frame and placement states with their setters, the repaint keys
 *   and the label props the paint reads
 * @returns {{attachRoot: Function, nodes: object}} the layer root's callback ref and the label node refs
 */
export function useLabelEngine(args) {
  const {
    map, pane, frame, setFrame, placement, setPlacement, starKey, plannedKey, bottomInset, pillClearance, chromeKey, warnRegions,
    selectedName, paintInputs,
  } = args;
  const nodes = useLabelRefs();
  const paint = useLabelPaint({
    map, ...paintInputs, selectedName, setFrame, nodes,
  });
  useLabelRepaint({
    map, pane, paint, nodes, bottomInset, chromeKey, starKey, plannedKey, warnRegions, words: paintInputs.words,
    eventType: paintInputs.eventType,
  });
  useLabelPlacement({
    frame, placement, setPlacement, map, nodes, bottomInset, pillClearance, selectedName,
  });
  useLabelGlue(map, nodes);
  return { attachRoot: nodes.attachRoot, nodes };
}
