import {
  useCallback, useEffect, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import { drawTiles } from '../utils/heatField.js';
import { createLandMask } from '../utils/landMask.js';
import { paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';
import { useMapSurfaceTheme } from '../hooks/useMapSurfaceTheme.js';
import { POINT_SCORE_INDEX } from '../utils/heatSpots.js';
import { useHeatCanvas } from '../hooks/useHeatCanvas.js';
import { useHeatGesture } from '../hooks/useHeatGesture.js';
import { useLandUpgrade } from '../hooks/useLandUpgrade.js';
import { fadeAt } from '../utils/heatHandover.js';
import {
  bloomOptions, clipOptions, coastAlphaAt, drawCoast, drawRings, fieldOptions, outlineWidthAt, placeBitmap,
  placeOptions,
} from '../utils/heatLayerPaint.js';

/**
 * The pane the field is painted into, and its stacking order.
 *
 * <p>350 is deliberately between Leaflet's own tile pane (200) and its overlay/marker panes
 * (400/600), so the field sits ON the basemap and UNDER everything that means something specific:
 * the azimuth lines, the aurora viewline, the label chips and every popup. A field painted above
 * them would be a wash over the answer rather than the ground beneath it.
 */
const HEAT_PANE = 'wf-heat';
const HEAT_PANE_Z = 350;

/** One canvas, so the hook's keyed registry has exactly one entry. */
const CANVAS_KEY = 'field';

/**
 * The handover band (D8): the zoom range across which the Legend's handover indicator reads — moved
 * to `utils/heatHandover.js` at map-tab-v2-plan.md §3 P10 (its own doc comment carries the full
 * "why 10.4→12.0/0.12" reasoning) so the Legend panel's handover indicator can read the same
 * fraction without eagerly pulling this module's own `heatField.js` import into every mount's
 * bundle. Re-exported below so this file's own existing imports/tests are unaffected.
 */
export { coastAlphaAt, fadeAt, outlineWidthAt };

/**
 * The field's own pane: the one the map already has, or a new one (see the state initialiser that calls this).
 *
 * @param {object} map the Leaflet map
 * @returns {?HTMLElement} the pane, or null for a map that cannot make one
 */
function makeHeatPane(map) {
  if (!map?.createPane) return null;
  const el = map.getPane?.(HEAT_PANE) || map.createPane(HEAT_PANE);
  if (el?.style) {
    el.style.zIndex = String(HEAT_PANE_Z);
    // The field is a picture, not a control: every click belongs to the map or to a chip.
    el.style.pointerEvents = 'none';
  }
  // ⚠️ Leaflet does NOT scale a pane's contents during a zoom animation. Only elements carrying
  // `leaflet-zoom-animated` and their own `zoomanim` handler do (`GridLayer`, `Renderer`); the map
  // merely puts `leaflet-zoom-anim` on `_mapPane` and fires the event. And `_move` suppresses
  // `zoom`/`move` for the whole 250 ms of a wheel or double-click zoom, so this layer would hold
  // its pre-zoom pixels at its pre-zoom offset and then snap. `leaflet-zoom-hide` is Leaflet's own
  // answer for a layer that does not animate: the field steps aside for the transition and
  // `zoomend`'s un-throttled repaint brings it back sharp, which is honest where a detached smear
  // is not.
  el?.classList?.add('leaflet-zoom-hide');
  return el || null;
}

/**
 * The host's own measurement — the map's size, which is the SAME quantity {@code drawTiles} will
 * use when it paints.
 *
 * <p>The hook's default derivation cannot work here: a Leaflet pane is absolutely positioned with
 * no intrinsic box, so the canvas's parent measures 0 wide. Handing the hook {@code map.getSize()}
 * also closes, by construction, the class of defect P2 was caught by in a browser — one end
 * measuring a different quantity from the other.
 *
 * @param {object} map the Leaflet map
 * @returns {?{width: number, height: number}} null while the map is off screen or has no size
 */
function measureMap(map) {
  // ⚠️ `offsetWidth` first, and it is not a second opinion about the size — it is the only way to
  // tell that the map is not on screen. The shell hides a deselected panel with `display: none`
  // rather than unmounting it, and Leaflet's `getSize()` returns its CACHED `_size`, so a hidden
  // map still reports 800×500 quite happily. Without this every briefing poll ran a full
  // `drawTiles` into a canvas nobody could see, for as long as the reader stayed on the Plan tab.
  const container = map?.getContainer?.();
  if (container && !container.offsetWidth) return null;
  const size = map?.getSize?.();
  return size ? { width: size.x, height: size.y } : null;
}

/**
 * The heat field, hosted on the Leaflet map — the same kernel the Plan tab's strip and row maps
 * paint, over tiles instead of a vendored coastline.
 *
 * <h2>Why it is a third consumer of one hook and not a third canvas host</h2>
 *
 * <p>P3 extracted {@code useHeatCanvas} from the strip and measured, in the same breath, that it
 * did not yet generalise here: it waited on {@code land()} (which {@code drawTiles} never reads),
 * it had no throttled imperative repaint, and its change gate watched width alone. P4 widened those
 * three rather than writing a host that would drift from the other two — the hook's own docs record
 * each. What this component owns is what a host is allowed to own: its pane, its dials and its
 * event wiring.
 *
 * <h2>Throttle, never debounce</h2>
 *
 * <p>{@code move}/{@code zoom}/{@code viewreset}/{@code resize} take the throttled
 * {@code repaint} — at most one paint per animation frame, and the FIRST event in a frame is the
 * one that schedules it. {@code moveend}/{@code zoomend} take {@code repaintNow}, which paints in
 * the calling tick. A debounce would push the frame back on every event of a drag and so paint
 * nothing at all until the finger stopped, which is the stale-overlay lesson `map-tab.js:96-100`
 * records.
 *
 * <h2>The canvas lives in a pane, so it has to be pushed back to the container origin</h2>
 *
 * <p>{@code drawTiles} projects through {@code map.latLngToContainerPoint}, i.e. in CONTAINER
 * coordinates. A Leaflet pane sits inside {@code _mapPane}, which is translated as you drag — so a
 * canvas at the pane's own origin drifts by exactly that translation. {@code setPosition} to
 * {@code containerPointToLayerPoint([0, 0])} cancels it. The reward for being inside the pane
 * rather than floating above the map is that a zoom ANIMATION scales the field with the tiles, for
 * free, and {@code zoomend}'s un-throttled repaint then redraws it sharp.
 *
 * @param {object}   props
 * @param {Array}    props.points the kernel points for the selected window, already filtered to
 *        the places the map's own controls say count (see {@code MapView}'s `heatPoints`)
 * @param {Array}    [props.unrated] the window's "not rated yet" places ({@code unratedPointsFor}'s
 *        shape), already narrowed as {@code points} is; the ground around them is hatched UNDER the
 *        field (thin-sample plan F4). Null or empty draws nothing, so a night, an unscored window
 *        and every existing caller paint exactly what they did.
 * @param {?Array}  [props.outside] the places OUTSIDE a Lite reader's sub-regions ({@code gated}), same
 *        point shape as {@code unrated}; present (even empty) only when the briefing body is shaped.
 *        With {@code allowed} it draws the veil under the field and the dashed outline after it, both
 *        clipped to land and so only below {@link LAND_CLIP_MAX_ZOOM}. Null (every Pro, Admin and
 *        flag-off reader) spreads no key, so the kernel sees today's exact options.
 * @param {?Array}  [props.allowed] every other place, rated or not (the veil yields to them, the
 *        outline traces them). Ignored without {@code outside}.
 * @param {?number}  props.conf   the window's confidence as a 0–1 scalar; the kernel desaturates
 *        and thins with it, so a day-4 guess cannot look as authoritative as tonight
 * @param {?{lat: number, lon: number}} [props.homeCoords] the saved home postcode's coordinates,
 *        or null when none is saved — gates the reach rings (map-tab-v2-plan.md §3 P8) exactly as
 *        it gates `CentreOnHomeControl`.
 * @param {boolean}  [props.rings] whether the reach rings are switched on. Defaults false so a
 *        caller that never passes it (every existing mount) draws none — the Map tab's own state
 *        defaults to true and is threaded down explicitly.
 * @param {number}   [props.dim] a factor on the FIELD's fill opacity, 1 by default (no change). Ask
 *        PhotoCast's picks pass less than 1 so the field steps back behind the numbered chips; it
 *        reaches the fill inside the draw and nothing else, so the coastline stroke and the reach
 *        rings that share the canvas keep their own strength. A change repaints (it is a dependency
 *        of the paint callback, which is what the canvas hook repaints on).
 * @param {Function} [props.ramp] a `(score) => [r, g, b]` colour function handed to the kernel as
 *        `opts.ramp` (aurora, `aurora-heat-plan.md` §3 A2); null by default, which paints with the active
 *        theme's ramp (`rampFor(useMapSurfaceTheme())`). The theme's palette and ramp are paint dependencies, so a theme
 *        change repaints the canvas.
 * @param {{rgb: number[], from: number, a: number}} [props.bloom] the bloom colour, gate and
 *        strength of an injected ramp (`AURORA_BLOOM`). When set it asks for the bloom whatever the
 *        ramp is in use (plan D3); null leaves the default bloom rule.
 */
export default function MapHeatLayer({
  points, unrated = null, stood = null, outside = null, allowed = null, conf = null,
  homeCoords = null, rings = false, dim = 1, ramp = null, bloom = null, bloomAllowed = true,
}) {
  const map = useMap();
  // The map surface's theme: dark under an aurora window even on a light page (the night island).
  const theme = useMapSurfaceTheme();
  const palette = paletteFor(theme);
  const themeRamp = rampFor(theme);

  /**
   * The land clip's own {@code Path2D} cache (map-tab-v2-plan.md §3 P4) — one per map mount, in a
   * state initialiser for the same reason the pane below is: it must exist before the first paint
   * runs, not after a second render pass triggered by a {@code useMemo} recompute.
   */
  const [landMask] = useState(() => createLandMask(map));

  /**
   * The pane, made in a state initialiser so it exists on the FIRST render.
   *
   * <p>The {@code CentreOnHomeControl} precedent, and for the same reason: the portal needs
   * somewhere to go without a second render pass, and here it is also what lets the canvas be
   * registered before the hook's mount effect runs — otherwise the first paint would depend on the
   * measurement retry noticing a canvas that had arrived late.
   *
   * <p>{@code getPane} first, because {@code createPane} builds a fresh div and overwrites the
   * map's registry every time it is called: under StrictMode's double invocation that would leak
   * one detached pane per mount, and the portal would render into the one the map had forgotten.
   */
  const [pane] = useState(() => makeHeatPane(map));

  // Handed to the hook, which needs it memoised: see {@link measureMap}.
  const measure = useCallback(() => measureMap(map), [map]);

  // {@link fadeAt}'s `markers` component survives as the Legend indicator's own fraction
  // (`MapView`'s `legendHandoverFraction`, via `utils/heatHandover.js`): the handover's progress,
  // no longer an opacity anything paints at.

  /**
   * What the last completed paint is registered to; null until the first paint. {@code zoom},
   * {@code pos} (the layer position it was placed at), {@code topLeft} (the LatLng under its
   * top-left pixel) and {@code view} (the settle's view key) are read by {@code onGesture} and
   * {@code settle}; {@code transformed} is true while a gesture transform sits on the canvas.
   */
  const drawnRef = useRef(null);

  const paint = useCallback(({ width, height, canvases }) => {
    const canvas = canvases.get(CANVAS_KEY);
    if (!canvas || !map?.getZoom) return;
    drawnRef.current = placeBitmap(map, canvas, drawnRef.current?.transformed);
    const { zoom } = drawnRef.current;
    const { clipActive, landPath, clipOpts } = clipOptions(map, zoom, landMask);
    const field = fieldOptions(map, {
      zoom, conf, dim, ramp, themeRamp, palette,
    });

    drawTiles(canvas, map, points, POINT_SCORE_INDEX, {
      ...field,
      // Absent, not false, for a window with no rating; see `bloomOptions`.
      ...bloomOptions({ bloom, bloomAllowed, palette }),
      ...placeOptions({
        map, zoom, unrated, stood, outside, allowed, clipActive, landPath,
      }),
      // Below LAND_CLIP_MAX_ZOOM this spreads all five clip keys (clipPath may still be null); at/above it, none at
      // all — absence, not a falsy value.
      ...clipOpts,
    });

    drawCoast(canvas, {
      width, height, zoom, landPath, clipOpts, palette,
    });
    drawRings(canvas, map, {
      width, height, zoom, rings, homeCoords, palette,
    });
  // `ramp`/`bloom` are REAL inputs, read above, and sit in the dependency array so that
  // Aurora -> Sunset -> Aurora repaints with the right ramp each way (aurora-heat-plan.md §6).
  }, [map, points, unrated, stood, outside, allowed, conf, landMask, rings, homeCoords,
    dim, ramp, bloom, bloomAllowed, palette, themeRamp]);

  const {
    attachFrame, canvasRef, geoFailed, repaint, repaintNow,
  } = useHeatCanvas({
    enabled: true,
    measureKey: CANVAS_KEY,
    paint,
    measure,
    // `drawTiles` itself draws no coastline and clips to nothing — the basemap carries the
    // geography; the land clip and coastline stroke above are painted by THIS component, straight
    // onto `drawTiles`'s own canvas, after it returns. With `requiresLand` true the hook would
    // decline every paint — the whole field, not just the clip — until the topology resolved,
    // which is the opposite of the graceful "paint unclipped, then upgrade" fallback P4 wants,
    // so the topology fetch and its retry are owned by this component's own mount effect below,
    // never by the hook.
    requiresLand: false,
  });

  // Effect order matters: the land load, then the map's events, then the frame.
  useLandUpgrade(landMask, repaintNow);
  useHeatGesture({
    map, drawnRef, repaint, repaintNow, landMask,
  });

  /**
   * The container as the hook's observed frame.
   *
   * <p>Leaflet's own {@code resize} event fires only when something calls {@code invalidateSize},
   * and on this arm that is {@code MapSizeSync} on a nonce. A container that changes size for any
   * other reason — the overlay's filter drawer, a pane revealed at a width it was not hidden at —
   * would otherwise repaint late or not at all. This is also the case the hook's change gate was
   * widened to both dimensions for: the drawer takes height and leaves the width alone.
   */
  useEffect(() => {
    const container = map?.getContainer?.();
    if (!container) return undefined;
    attachFrame(container);
    return () => attachFrame(null);
  }, [map, attachFrame]);

  // With `requiresLand` off the only way this is set is a browser refusing a 2d context, which is
  // terminal for this host — `measureAndPaint` declines from then on. Rendering the canvas anyway
  // would leave an empty element under a toolbar whose legend is still explaining a ramp.
  if (!pane || geoFailed) return null;

  return createPortal(
    <canvas
      // The field is decorative in the accessibility sense: it says nothing the rest of the tab
      // does not, and every place it paints is on the map as a chip with a name.
      aria-hidden="true"
      data-testid="map-heat-canvas"
      ref={canvasRef(CANVAS_KEY)}
      style={{ position: 'absolute', left: 0, top: 0 }}
    />,
    pane,
  );
}

MapHeatLayer.propTypes = {
  points: PropTypes.arrayOf(PropTypes.shape({
    lat: PropTypes.number,
    lng: PropTypes.number,
    rid: PropTypes.string,
    r: PropTypes.arrayOf(PropTypes.number),
  })).isRequired,
  unrated: PropTypes.arrayOf(PropTypes.shape({
    lat: PropTypes.number,
    lng: PropTypes.number,
    rid: PropTypes.string,
  })),
  stood: PropTypes.arrayOf(PropTypes.shape({
    lat: PropTypes.number,
    lng: PropTypes.number,
    rid: PropTypes.string,
  })),
  outside: PropTypes.arrayOf(PropTypes.shape({
    lat: PropTypes.number,
    lng: PropTypes.number,
    rid: PropTypes.string,
  })),
  allowed: PropTypes.arrayOf(PropTypes.shape({
    lat: PropTypes.number,
    lng: PropTypes.number,
    rid: PropTypes.string,
  })),
  conf: PropTypes.number,
  homeCoords: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
  rings: PropTypes.bool,
  /** A factor on the field's fill opacity (default 1) — Ask's picks dim the field behind them. */
  dim: PropTypes.number,
  /** An injected `(score) => [r, g, b]` ramp (aurora); null keeps the scoreRamp module state. */
  ramp: PropTypes.func,
  /** False withholds the ember bloom (an UNRATED window); the aurora bloom is untouched. */
  bloomAllowed: PropTypes.bool,
  /** An injected bloom `{rgb, from, a}` (aurora's `AURORA_BLOOM`); null keeps the default bloom rule. */
  bloom: PropTypes.shape({
    rgb: PropTypes.arrayOf(PropTypes.number).isRequired,
    from: PropTypes.number.isRequired,
    a: PropTypes.number.isRequired,
    passes: PropTypes.arrayOf(PropTypes.shape({ blur: PropTypes.number, alpha: PropTypes.number })),
  }),
};
