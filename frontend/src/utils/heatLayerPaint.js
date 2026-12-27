import L from 'leaflet';
import {
  clamp, fit, radiusFor,
} from './heatField.js';
import { fadeAt, LAND_CLIP_MAX_ZOOM } from './heatHandover.js';
import { stoodFieldPointsFor } from './mapStandDown.js';
import { pxPerKmAtHome, RING_MIN_PX, RING_TIERS } from './reachRings.js';

/**
 * The Leaflet heat layer's painting, as pure helpers ({@code MapHeatLayer} calls them on every paint): the dials, the
 * option groups {@code drawTiles} takes, and the coast and reach rings drawn after it on the same canvas.
 *
 * <p>Each option group is returned whole or not at all: a key is absent rather than {@code undefined} or false, so the
 * kernel sees exactly the options it did before the group existed.
 */

/**
 * The kernel dials for this host — §4.5's numbers, and the prototype's before that.
 *
 * <p>Re-tuned at map-tab-v2-plan.md §3 P4 — {@code 7200m / 30–190px}, from
 * {@code 8500m / 34–240px} — in the SAME commit as the land clip below, because the two were
 * co-tuned: the old radius is part of why the field swam offshore
 * (docs/design/map-tab-v2/README.md, "The heat field").
 *
 * <p>{@code HEAT_OPACITY} corrected 0.9 → 0.92 on 2026-09-03: the design bundle's map surface has
 * always painted at {@code opacity:0.92*alpha} (docs/design/map-tab-v2/map-tab-v2.js:173), but 0.9
 * was the pre-existing repo value the P4 re-tune above never listed as a deliberate change — an
 * unledgered drift a spec-vs-shipped audit caught. See map-tab-v2-plan.md §4 for the ledger entry.
 *
 * <p>{@code RADIUS_MAX_PX} re-tuned 190 → 400 on 2026-10-02 (owner report: field invisible at zoom
 * ~12 with 4-star chips). At zoom 12 (~22 m/px at lat 55) 7.2 km is ~330 px, so the old cap bit and
 * shrank the field into blobs around each chip instead of covering the same countryside; it stacked
 * with the 0.12 floor in `heatHandover.js` (now 0.35).
 */
const HEAT_OPACITY = 0.92;
const RADIUS_METRES = 7200;
const RADIUS_MIN_PX = 30;
const RADIUS_MAX_PX = 400;
const GRID = 6;
const BLUR = 4;

/**
 * The bloom flag for this surface — `docs/design/map-tab-v2/README.md`, "The heat bloom (required
 * on a dark ground)" table's "Map tab field" row (3.0/190/2.4). No `bloomFrom`/`bloomA`/`bloomBlur`
 * dial is set here: the kernel's own defaults in `heatField.js` (`field()`'s `bloomFrom`/`bloomA`,
 * `blitField`'s `bloomBlur`) already ARE that row, so this host asks only for the layer to exist.
 * `bloomFrom` stays at 3.0 on every surface painted with the shared ramp, so only the warm
 * stops (3.2 and up) glow; to tame a small surface, cut `bloomBlur`, never raise the gate.
 * A ramp injected via `opts.ramp` (aurora, plan §4 #4) may pass its own `bloomFrom` (3.4).
 */
const FIELD_BLOOM = 1;

/**
 * The land clip (map-tab-v2-plan.md §3 P4) — dropped at/above this zoom, where a 1:50m
 * coastline's own survey error would show as a visibly false coast. By then the field is already
 * close to `heatHandover.js`'s {@code FADE_TO} floor opacity, so an unclipped wash over water reads less wrong than a
 * hard edge in the wrong place (docs/design/map-tab-v2/README.md, "The heat field").
 *
 * <p>Re-checked 2026-10-02 after the floor rose to 0.35: the field now shows above this zoom and
 * spills softly over the sea at the Northumberland coast. Extending the clip to zoom 14 was tried
 * and rejected — at zoom 12 around Bamburgh the 1:50m coast cut straight diagonals through the
 * water and across the headland, a visibly false coast, worse than a graded wash. Left at 11.5.
 */

/**
 * The outline of a Lite reader's sub-regions is 1.4px stroked zoomed out and 1.6px zoomed in (the S5
 * handoff, task 1), moving between the two across the zooms the field is read at.
 */
const OUTLINE_WIDTH_FAR = 1.4;
const OUTLINE_WIDTH_NEAR = 1.6;
const OUTLINE_ZOOM_FAR = 8;
const OUTLINE_ZOOM_NEAR = 11;

/**
 * The outline's stroke width at a zoom: {@link OUTLINE_WIDTH_FAR} at/below zoom 8, rising linearly to
 * {@link OUTLINE_WIDTH_NEAR} at/above zoom 11.
 *
 * @param {number} zoom the map's current zoom
 * @returns {number} the width in CSS px
 */
export function outlineWidthAt(zoom) {
  const t = clamp((zoom - OUTLINE_ZOOM_FAR) / (OUTLINE_ZOOM_NEAR - OUTLINE_ZOOM_FAR), 0, 1);
  return OUTLINE_WIDTH_FAR + (OUTLINE_WIDTH_NEAR - OUTLINE_WIDTH_FAR) * t;
}

/**
 * The clip's own blur, in px of the target canvas's BITMAP (a {@code ctx.filter} length ignores the transform; the
 * soft route scales it for its smaller surface, so it looks the same) — a hard {@code ctx.clip()} would put a crisp
 * edge through a blurred field, which reads as an artefact wherever the eye knows the line should not be sharp.
 */
const LAND_CLIP_SOFT_PX = 4;

/**
 * The seaward dilation of the land mask, in metres of Natural Earth 1:50m survey slack. Without
 * it, clipping raw erased 7 of 51 coastal locations (including a 5★) by cutting through their own
 * gaussian core — a rated location painting as empty ground being worse than the bug the clip
 * fixes (docs/design/map-tab-v2/README.md, "The heat field").
 */
const COAST_ERROR_METRES = 4200;
const COAST_ERROR_MIN_PX = 3;
const COAST_ERROR_MAX_PX = 120;

/**
 * The stand-down hatch's disc radius (big-seas plan F3): the design's `radiusFor(map, 6500, 22, 150)`.
 * Smaller than the field's own radius, so a stood place's hatch hugs the place.
 */
const STAND_RADIUS_METRES = 6500;
const STAND_RADIUS_MIN_PX = 22;
const STAND_RADIUS_MAX_PX = 150;

/**
 * The coastline stroke's own fade-out, independent of the land clip's own threshold above: the
 * stroke is gone by zoom 11, a county-scale zoom below where the clip itself drops (11.5), because
 * past it the basemap's own detail has taken over asserting the coast.
 */
const COAST_STROKE_MAX_ZOOM = 11;
const COAST_STROKE_FADE_SPAN = 1.6;
const COAST_STROKE_MAX_ALPHA = 0.5;
const COAST_STROKE_WIDTH = 0.8;

/**
 * The coastline stroke's alpha at a given zoom — {@code clamp((11 − zoom) / 1.6, 0, 1) × 0.5}.
 *
 * <p>Exported so the fade can be pinned precisely on pure numbers, the way {@link fadeAt} already
 * is, rather than parsed back out of a canvas {@code strokeStyle} string.
 *
 * @param {number} zoom the map's current zoom
 * @returns {number} 0 at/above {@link COAST_STROKE_MAX_ZOOM}, rising to 0.5 as the zoom falls
 */
export function coastAlphaAt(zoom) {
  return clamp(
    (COAST_STROKE_MAX_ZOOM - zoom) / COAST_STROKE_FADE_SPAN, 0, 1,
  ) * COAST_STROKE_MAX_ALPHA;
}

/**
 * Reach rings (map-tab-v2-plan.md §3 P8) — dashed circles at the shared 25/50 mi tiers around
 * home, drawn on the SAME canvas as the coastline stroke, in the same paint pass. The tiers are
 * `utils/reachRings.js`'s one definition, shared with the since-deleted `WindowRowFieldMap`'s own rings on the Plan
 * popup's field map (decision D-4) — a second set of numbers here would silently disagree with
 * that surface's circles.
 *
 * <p>Gated on the SAME zoom the field/label handover treats as "still answering WHERE" (README
 * "Reach rings": below zoom 10.6) — past it the question has become WHICH, and a ring answering a
 * distance question has nothing left to add. Also gated on a saved home postcode and the `rings`
 * prop (default false here; the Map tab's own state defaults it true and is where a future Legend
 * panel toggle — P10 — will reach it).
 */
const RING_MAX_ZOOM = 10.6;
const RING_DASH = [3, 4];
const RING_LINE_WIDTH = 1;

/**
 * A ring wider than this multiple of the frame's larger side is entirely off-frame — skip it.
 * the since-deleted {@code WindowRowFieldMap}'s own constant of the same name and value; not exported from
 * `utils/reachRings.js` because it is a per-host DISPLAY concern (how big a frame this host has),
 * not a fact about the tiers themselves — see that module's own note on why only the tiers and the
 * legibility floor are shared.
 */
const RING_OFFFRAME_FACTOR = 1.15;

/** The settle's view key: centre and zoom, as one string. */
export function viewKey(map) {
  const c = map.getCenter?.();
  return c ? `${c.lat},${c.lng},${map.getZoom()}` : '';
}

/**
 * Draws the reach rings straight in CONTAINER coordinates via {@code latLngToContainerPoint} —
 * exactly like {@code drawTiles}'s own points, and UNLIKE the coastline stroke just above: there
 * is no absolute-pixel {@code Path2D} here, so the canvas already being glued to the container
 * origin (`setPosition`, in the paint callback) is enough on its own — no `clipDx`/`clipDy`
 * translate is needed or applied.
 *
 * @param {CanvasRenderingContext2D} ctx the field's own context, already sized via {@code fit}
 * @param {object} map the Leaflet map
 * @param {{lat: number, lon: number}} homeCoords
 * @param {{width: number, height: number, stroke: string}} frame the frame's width and height in px (for the
 *        off-frame skip) and the ring colour (`paletteFor(theme).mapRingStroke`)
 */
function drawReachRings(ctx, map, homeCoords, { width, height, stroke }) {
  const homePt = map.latLngToContainerPoint([homeCoords.lat, homeCoords.lon]);
  // Measured at HOME's own latitude, never the viewport centre's (map-tab-v2-plan.md §3 P8
  // review) — `utils/reachRings.pxPerKmAtHome`'s own doc comment has the full reasoning: Web
  // Mercator's ground resolution varies with latitude, so a ring centred on a fixed point must be
  // measured at THAT point to stay a stable size as the reader pans.
  const pxPerKm = pxPerKmAtHome(map, homeCoords);
  ctx.save();
  ctx.setLineDash(RING_DASH);
  ctx.lineWidth = RING_LINE_WIDTH;
  ctx.strokeStyle = stroke;
  for (const ring of RING_TIERS) {
    const r = ring.km * pxPerKm;
    // The SAME two skip rules the since-deleted `WindowRowFieldMap`'s own rings apply: illegibly small (the shared
    // `RING_MIN_PX` floor), or so large the circle is entirely off-frame (a per-host ceiling —
    // see `RING_OFFFRAME_FACTOR`'s own note on why it is not shared).
    if (r < RING_MIN_PX || r > Math.max(width, height) * RING_OFFFRAME_FACTOR) continue;
    ctx.beginPath();
    ctx.arc(homePt.x, homePt.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Re-registers the canvas to the container origin and records what the coming paint is registered to.
 *
 * @param {object} map the Leaflet map
 * @param {HTMLCanvasElement} canvas the field's canvas
 * @param {boolean} [wasTransformed] a gesture transform is on the canvas and must go first
 * @returns {{canvas: HTMLCanvasElement, zoom: number, pos: {x: number, y: number}, topLeft: ?object, view: string,
 *   transformed: boolean}} the record the gesture and settle rules read
 */
export function placeBitmap(map, canvas, wasTransformed) {
  // Clear any gesture transform explicitly first, so a settle never depends on `setPosition`'s
  // 3D path (`Browser.any3d`) to drop the scale; `setPosition` then writes the translate.
  if (wasTransformed) canvas.style.transform = '';
  const pos = map.containerPointToLayerPoint([0, 0]);
  L.DomUtil?.setPosition?.(canvas, pos);
  return {
    canvas,
    zoom: map.getZoom(),
    pos: { x: pos.x, y: pos.y },
    topLeft: map.containerPointToLatLng ? map.containerPointToLatLng([0, 0]) : null,
    view: viewKey(map),
    transformed: false,
  };
}

/**
 * The land clip (map-tab-v2-plan.md §3 P4) — dropped at/above {@code LAND_CLIP_MAX_ZOOM}. `landPath`
 * can still be null below the threshold while the topology is in flight: the kernel treats a
 * null `clipPath` as no clip at all, which is the graceful, prototype-matching fallback the
 * component's load effect resolves out of the moment `load()` settles.
 *
 * @param {object} map the Leaflet map
 * @param {number} zoom the zoom being painted
 * @param {{get: Function}} landMask the {@code createLandMask} cache
 * @returns {{clipActive: boolean, landPath: ?object, clipOpts: ?object}} the clip and, below the
 *   threshold, the five clip keys ({@code clipPath} may still be null)
 */
export function clipOptions(map, zoom, landMask) {
  const clipActive = zoom < LAND_CLIP_MAX_ZOOM;
  const landPath = clipActive ? landMask.get() : null;
  if (!clipActive) return { clipActive, landPath, clipOpts: null };
  const origin = map.getPixelBounds().min;
  return {
    clipActive,
    landPath,
    clipOpts: {
      clipPath: landPath,
      clipSoft: LAND_CLIP_SOFT_PX,
      clipGrow: radiusFor(map, COAST_ERROR_METRES, COAST_ERROR_MIN_PX, COAST_ERROR_MAX_PX),
      clipDx: -origin.x,
      clipDy: -origin.y,
    },
  };
}

/**
 * The ember bloom (Fell F3a, D3; light carries a subtractive ink bloom of its own, F4b review P1). It is
 * withheld for a window with no rating (`bloomAllowed`), which yields NO keys at all, not falsy ones.
 * The aurora arm comes FIRST (plan D3): an injected `bloom` asks for the glow with its own colour, gate and strength.
 * The ember arm also needs the theme's palette to carry a bloom colour.
 *
 * @param {{bloom: ?object, bloomAllowed: boolean, palette: object}} inputs the injected bloom, the permission and the theme
 * @returns {?object} the bloom keys, or null for none
 */
export function bloomOptions({ bloom, bloomAllowed, palette }) {
  if (bloom) {
    return {
      bloom: FIELD_BLOOM,
      bloomFrom: bloom.from,
      bloomA: bloom.a,
      bloomRGB: bloom.rgb,
      ...(bloom.passes ? { bloomPasses: bloom.passes } : null),
    };
  }
  if (!bloomAllowed || !palette.bloom) return null;
  return {
    bloom: FIELD_BLOOM,
    bloomRGB: palette.bloom,
    ...(palette.bloomComposite && palette.bloomComposite !== 'lighter' ? { bloomComposite: palette.bloomComposite } : null),
    ...(palette.bloomA != null ? { bloomA: palette.bloomA } : null),
  };
}

/**
 * The option groups that describe places beside the rated points. Absence, not an empty array: `drawTiles` then sees
 * today's exact options object. The field's `opacity` is the hatches' too: `paintUnknown` reads it from the same
 * options, so they fade with the field at the handover and under Ask's dim.
 *
 * @param {{map: object, zoom: number, unrated: ?Array, stood: ?Array, outside: ?Array, allowed: ?Array,
 *   clipActive: boolean, landPath: ?object}} inputs the window's place lists and the clip they depend on
 * @returns {object} the keys that apply, possibly none
 */
export function placeOptions({
  map, zoom, unrated, stood, outside, allowed, clipActive, landPath,
}) {
  return {
    ...(unrated?.length ? { unrated } : null),
    // The stand-down hatch (big-seas plan F3), the same absence rule; it fades and dims with the
    // field through the same `opacity`.
    ...(stood?.length
      ? { stood, standRadius: radiusFor(map, STAND_RADIUS_METRES, STAND_RADIUS_MIN_PX, STAND_RADIUS_MAX_PX) } : null),
    // The same list blended into the colour at 1 star (stood-down-field plan D2): draw time only, never
    // a point set, so every count and the hatch's rated mask are unchanged.
    ...(stood?.length ? { stoodField: stoodFieldPointsFor(stood) } : null),
    // Outside the picks (sub-regions-plan S5a): only for a shaped body, and only where the land clip
    // is live (below LAND_CLIP_MAX_ZOOM, with the land path in hand) — the veil and the outline are
    // statements about LAND, and unclipped they would wash the sea. Absence, not an empty array.
    ...(Array.isArray(outside) && clipActive && landPath
      ? { outside, allowed: allowed || [], outlineWidth: outlineWidthAt(zoom) } : null),
  };
}

/**
 * The kernel's options that do not depend on a place list or the clip, for one window.
 *
 * @param {object} map the Leaflet map
 * @param {{zoom: number, conf: ?number, dim: number, ramp: ?Function, themeRamp: object, palette: object}} window
 *   the window's confidence and fill factor, and the colours it is painted in
 * @returns {object} the dials
 */
export function fieldOptions(map, {
  zoom, conf, dim, ramp, themeRamp, palette,
}) {
  const fade = fadeAt(zoom, palette.heatFloor ?? undefined);
  return {
    radius: radiusFor(map, RADIUS_METRES, RADIUS_MIN_PX, RADIUS_MAX_PX),
    grid: GRID,
    blur: BLUR,
    // Null rather than 1 when the window carries no tier: `field` reads `conf == null` as full
    // confidence, which is the honest default for a window the backend declined to qualify —
    // the haze is a qualifier on a claim, not a claim of its own.
    conf,
    // `dim` steps the FILL back while Ask's picks are on the map (`MapView`'s `ASK_HEAT_DIM`). It
    // is a factor here, inside the draw, and nowhere else: the coastline stroke and the reach
    // rings are drawn on this same canvas, and an opacity on the pane would dim them too.
    opacity: (palette.fieldOpacity ?? HEAT_OPACITY) * fade.heat * dim,
    // Light's field alpha (255): the kernel's own 206 default stays dark's.
    ...(palette.fieldAlpha != null ? { alpha: palette.fieldAlpha } : null),
    // The local peak (map-tab.md) belongs to the sky ratings' score ramp only: an injected ramp (the aurora's) keeps
    // the plain blended field it always had.
    localPeak: ramp == null,
    palette,
    ramp: ramp || themeRamp.rgb,
  };
}

/**
 * The coastline stroke, from the SAME Path2D the clip uses (never a second geometry) — drawn on
 * the same canvas, after the field, whenever the fade alpha is above zero: even an empty
 * point set or a field already at its floor opacity still gets a coast, because the coast is
 * furniture, not a claim about the data (map-tab-v2-plan.md §3 P4). Skipped only when there is
 * no path to stroke — the same graceful "topology not here yet" fallback as the clip.
 *
 * @param {HTMLCanvasElement} canvas the field's canvas, already painted
 * @param {{width: number, height: number, zoom: number, landPath: ?object, clipOpts: ?object, palette: object}} paint
 *   the frame, the land path and the clip's translation
 */
export function drawCoast(canvas, {
  width, height, zoom, landPath, clipOpts, palette,
}) {
  const coastAlpha = coastAlphaAt(zoom);
  if (!(coastAlpha > 0 && landPath)) return;
  // Reacquires the SAME context `drawTiles` just painted into — `fit`'s backing-store write is
  // guarded against reallocation when the size has not changed, so this costs a transform
  // reset, not a fresh canvas.
  const ctx = fit(canvas, width, height);
  ctx.save();
  ctx.translate(clipOpts.clipDx, clipOpts.clipDy);
  ctx.strokeStyle = palette.mapCoastStroke(coastAlpha);
  ctx.lineWidth = COAST_STROKE_WIDTH;
  ctx.stroke(landPath);
  ctx.restore();
}

/**
 * Reach rings (map-tab-v2-plan.md §3 P8) — same canvas, same paint pass, drawn last so they
 * sit over the field and the coastline rather than under them. Home-gated, toggle-gated and
 * zoom-gated; see {@code drawReachRings} for why no clip translate is needed.
 *
 * @param {HTMLCanvasElement} canvas the field's canvas
 * @param {object} map the Leaflet map
 * @param {{width: number, height: number, zoom: number, rings: boolean, homeCoords: ?object, palette: object}} paint
 *   the frame, the toggle, the home and the theme
 */
export function drawRings(canvas, map, {
  width, height, zoom, rings, homeCoords, palette,
}) {
  if (!(rings && zoom < RING_MAX_ZOOM && homeCoords?.lat != null && homeCoords?.lon != null)) return;
  const ctx = fit(canvas, width, height);
  drawReachRings(ctx, map, homeCoords, { width, height, stroke: palette.mapRingStroke });
}
