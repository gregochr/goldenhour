/**
 * The heat field's two drawing hosts: {@link drawGeoOn} (a static canvas with a d3 projection,
 * clipped to real coastline) and {@link drawTiles} (a Leaflet map, painted over the basemap),
 * plus {@link radiusFor}.
 *
 * <p>Split out of `heatField.js` (code-quality plan, Phase 3); that module re-exports
 * {@code drawTiles}, {@code radiusFor}, {@code REACH_FADE} and {@code REACH_DESAT} and wraps
 * {@link drawGeoOn} as {@code drawGeo}. The topmost of the `heatField*` family: it builds on the
 * kernel, the masks and the contours, and none of them imports it.
 */

import { geoPath } from 'd3-geo';
import { clamp } from './heatGeometry.js';
import {
  fit, land, paint, proj,
} from './heatFieldKernel.js';
import {
  hatchPlate, maskPoints, paintStandDownLayer, paintUnknownLayer, ratedMaskPoints, withStoodField,
} from './heatFieldMasks.js';
import { paintOutline, paintVeil, planOutsidePicks } from './heatFieldContours.js';

/** How much of a place's strength survives beyond the drive tier: the field's alpha and the hatches' opacity. */
export const REACH_FADE = 0.3;

/**
 * The static geo host's peak field alpha (of 255), in both themes; {@link GEO_FIELD_ALPHA_FOCUSED} when a
 * region is focused. It deliberately overrides any `opts.alpha`: a theme's `palette.fieldAlpha` is the live
 * map's (`MapHeatLayer`), never the thumbnails'. The light ramp's low stops and plate are tuned against
 * 206/255 under the blit's default 0.92 (`heatFieldLocalPeak.test.js`), so changing it needs that tuning redone.
 */
export const GEO_FIELD_ALPHA = 206;
/** {@link GEO_FIELD_ALPHA} when a region is focused, so the drilled-into region reads as the subject. */
export const GEO_FIELD_ALPHA_FOCUSED = 238;

/**
 * The geo host's peak field alpha for these options.
 *
 * @param {{focus?: *}} opts {@code drawGeo}'s options
 * @returns {number} {@link GEO_FIELD_ALPHA_FOCUSED} when focused, else {@link GEO_FIELD_ALPHA}
 */
function geoFieldAlpha(opts) {
  return opts.focus ? GEO_FIELD_ALPHA_FOCUSED : GEO_FIELD_ALPHA;
}
/** How far a beyond-reach place's colour is mixed toward its grey mean (0-1). */
export const REACH_DESAT = 0.5;

/**
 * Host A's implementation: a static canvas with a d3 projection, clipped to real coastline. The
 * documented, public entry is {@code drawGeo} in `heatField.js`, whose six-argument signature is
 * long-standing; this takes the canvas, size, catalogue and window as one {@code host} so the steps
 * below stay inside the five-parameter limit. Its options are documented there.
 *
 * @param {{cv: HTMLCanvasElement, w: number, h: number, spots: Array<object>, win: number}} host
 *        the target canvas, its size in CSS px, the catalogue and the window index
 * @param {object} [opts] see {@code drawGeo}
 * @returns {Function|null} the projection used, or null when it declines (no canvas, a box 20px or
 *          smaller in either dimension, or the land geometry not yet loaded)
 */
export function drawGeoOn(host, opts) {
  opts = opts || {};
  const {
    cv, w, h, spots, win,
  } = host;
  const landGeo = land();
  if (!cv || !(w > 20) || !(h > 20) || !landGeo) return null; // a zero measure throws on cv.width
  const ctx = fit(cv, w, h);
  const projection = proj(w, h, opts.fit);
  const path = geoPath(projection, ctx);
  const g = {
    ctx,
    w,
    h,
    path,
    landGeo,
    toXY: (s) => projection([s.lng, s.lat]),
    clip: () => path(landGeo),
  };
  paintPlate(g, opts);
  const pts = projectedPoints(g, spots, win);
  // Outside the picks (sub-regions-plan S5a): the veil first, on the plate; the outline after the
  // field. Absent unless the host passes `outside`, so every existing host's output is unchanged.
  const ground = opts.outside
    ? planOutsidePicks(maskPoints(opts.outside, g.toXY), maskPoints(opts.allowed, g.toXY), w, h, opts)
    : null;
  if (ground) paintVeil(ctx, w, h, ground, { ...opts, clip: g.clip });
  const bey = opts.beyond;
  const beyPts = bey ? projectedPoints(g, bey.points || [], win) : null;
  if (bey) paintBeyondHatches(g, bey, pts, beyPts, opts);
  paintWithinHatches(g, pts, opts);
  if (bey) paintBeyondField(g, bey, beyPts, opts);
  paint(
    ctx, w, h,
    withStoodField(pts, opts.stoodField, g.toXY),
    { ...opts, alpha: geoFieldAlpha(opts), clip: g.clip },
  );
  if (ground) paintOutline(ctx, ground, { ...opts, clip: g.clip });
  // After the field and before the coastline: the mark belongs to the plate, so it sits under the
  // edge that defines the plate. Ordinary callers never set it, so every existing host's paint
  // order is unchanged.
  if (opts.hatch) hatchPlate(ctx, w, h, g.clip, opts);
  paintCoast(g, opts);
  return projection;
}

/**
 * The sea and the land plate, the first two things {@link drawGeoOn} draws.
 *
 * @param {{ctx: CanvasRenderingContext2D, w: number, h: number, path: Function, landGeo: object}} g
 *        the host's drawing context
 * @param {{sea?: string, plate?: string}} opts the two fills
 */
function paintPlate(g, opts) {
  const {
    ctx, w, h, path, landGeo,
  } = g;
  // ⚠️ the palette's `heat.sea` (palette.js) is mirrored by `--color-heat-sea` in `index.css`, which the Plan thumbnails carry
  // as a CSS background so an unpainted canvas is the same ground as a painted one. The two are
  // independent constants — this host takes no CSS — so they must be moved together; a mismatch
  // shows as a flash of the wrong colour on every first paint. The token's own note says the same.
  ctx.fillStyle = opts.sea || opts.palette.heat.sea;
  ctx.fillRect(0, 0, w, h);
  ctx.beginPath();
  path(landGeo);
  ctx.fillStyle = opts.plate || opts.palette.heat.plate;
  ctx.fill();
}

/**
 * The coastline stroke, the last thing {@link drawGeoOn} draws.
 *
 * @param {{ctx: CanvasRenderingContext2D, path: Function, landGeo: object}} g the host's drawing
 *        context
 * @param {{stroke?: string, line?: number}} opts the stroke's ink and width
 */
function paintCoast(g, opts) {
  const { ctx, path, landGeo } = g;
  ctx.beginPath();
  path(landGeo);
  ctx.strokeStyle = opts.stroke || opts.palette.heat.coastStroke;
  ctx.lineWidth = opts.line || 0.7;
  ctx.stroke();
}

/**
 * Projects spots to the field's points, scoring each at window {@code win}.
 *
 * @param {{toXY: function(object): number[]}} g the host's drawing context
 * @param {Array<{lat: number, lng: number, r: number[], rid: *}>} spots the places
 * @param {number} win index into each spot's `r` scores
 * @returns {Array<{x: number, y: number, sc: number, rid: *}>} the points
 */
function projectedPoints(g, spots, win) {
  return spots.map((s) => {
    const p = g.toXY(s);
    return {
      x: p[0], y: p[1], sc: s.r[win], rid: s.rid,
    };
  });
}

/**
 * Beyond the tier: faded hatches under the within ones. They yield to every rated place, within or
 * beyond; the within hatches yield only to the within rated places.
 *
 * @param {object} g the host's drawing context
 * @param {{unrated?: Array<object>, stood?: Array<object>}} bey {@code opts.beyond}
 * @param {Array<object>} pts the within points
 * @param {Array<object>} beyPts the beyond points
 * @param {object} opts {@code drawGeo}'s options
 */
function paintBeyondHatches(g, bey, pts, beyPts, opts) {
  const allRated = ratedMaskPoints(pts.concat(beyPts));
  // `opacity` is the hatch factor only; the beyond field's paint options carry none.
  const fadedOpts = { ...opts, clip: g.clip, opacity: (opts.opacity ?? 1) * REACH_FADE };
  if (bey.unrated && bey.unrated.length) {
    paintUnknownLayer(g, maskPoints(bey.unrated, g.toXY), allRated, fadedOpts);
  }
  if (bey.stood && bey.stood.length) {
    paintStandDownLayer(g, maskPoints(bey.stood, g.toXY), allRated, fadedOpts);
  }
}

/**
 * The within hatches, above the plate and under the field so colour wins where a rated place is
 * near: the unrated hatch, then the stood-down ground (big-seas plan F3/F4). Both are absent by
 * default, so every existing host's output is exactly what it was.
 *
 * @param {object} g the host's drawing context
 * @param {Array<object>} pts the within points
 * @param {object} opts {@code drawGeo}'s options
 */
function paintWithinHatches(g, pts, opts) {
  if (opts.unrated && opts.unrated.length) {
    paintUnknownLayer(g, maskPoints(opts.unrated, g.toXY), ratedMaskPoints(pts), { ...opts, clip: g.clip });
  }
  if (opts.stood && opts.stood.length) {
    paintStandDownLayer(g, maskPoints(opts.stood, g.toXY), ratedMaskPoints(pts), { ...opts, clip: g.clip });
  }
}

/**
 * The beyond layer's faded field, under the within one. No `opacity` key: the blit reads it
 * (default .92) and the fade is in the alpha.
 *
 * @param {object} g the host's drawing context
 * @param {{stoodField?: Array<object>}} bey {@code opts.beyond}
 * @param {Array<object>} beyPts the beyond points
 * @param {object} opts {@code drawGeo}'s options
 */
function paintBeyondField(g, bey, beyPts, opts) {
  const fieldOpts = { ...opts };
  delete fieldOpts.opacity;
  paint(
    g.ctx, g.w, g.h,
    withStoodField(beyPts, bey.stoodField, g.toXY),
    {
      ...fieldOpts,
      alpha: geoFieldAlpha(opts) * REACH_FADE,
      desat: REACH_DESAT,
      bloom: null,
      clip: g.clip,
    },
  );
}

/**
 * Host B: a Leaflet map, painted over the basemap (the tiles carry the geography, so there is no
 * coastline to draw or clip to).
 *
 * @param {HTMLCanvasElement} cv target canvas, sized to the map
 * @param {object} map a Leaflet map
 * @param {Array<{lat: number, lng: number, r: number[], rid: *}>} spots the catalogue
 * @param {number} win index into each spot's `r` scores
 * @param {{score?: (spot: object) => number, unrated?: Array<object>, stood?: Array<object>,
 *        standRadius?: number}} [opts] `stood` hatches the ground around the weather-stood places
 *        ({@link paintStandDown}), after the unrated hatch and under the field; `score` lets a host
 *        score a location by something other than a solar window index — the Map tab's night
 *        events (astro, aurora) are derived, not present in `r[]` — and `unrated` hatches the
 *        ground around those places under the field (see `drawGeo` in `heatField.js`; the soft land clip applies),
 *        plus everything {@link field} and {@link paint} take
 * @returns {object|null} the painted field, or null when the map is too small
 */
export function drawTiles(cv, map, spots, win, opts) {
  opts = opts || {};
  const sz = map.getSize();
  const w = sz.x;
  const h = sz.y;
  if (!(w > 20) || !(h > 20)) return null;
  const ctx = fit(cv, w, h);
  const target = { ctx, w, h };
  ctx.clearRect(0, 0, w, h);
  const score = opts.score || ((s) => s.r[win]);
  const pts = spots.map((s) => {
    const p = map.latLngToContainerPoint([s.lat, s.lng]);
    return { x: p.x, y: p.y, sc: score(s), rid: s.rid };
  });
  // Outside the picks (sub-regions-plan S5a): only when the host passes `outside` (an array, possibly
  // empty). The veil goes first, on the plate and under both hatches; the outline waits until after
  // the field. A host that never passes it draws exactly what it always did.
  const project = (s) => {
    const p = map.latLngToContainerPoint([s.lat, s.lng]);
    return [p.x, p.y];
  };
  const ground = opts.outside
    ? planOutsidePicks(maskPoints(opts.outside, project), maskPoints(opts.allowed, project), w, h, opts)
    : null;
  if (ground) paintVeil(ctx, w, h, ground, opts);
  if (opts.unrated && opts.unrated.length) {
    paintUnknownLayer(target, maskPoints(opts.unrated, project), ratedMaskPoints(pts), opts);
  }
  // After the unrated hatch, before the field (big-seas plan F3): rated colour wins.
  paintStoodOnTiles(target, project, opts, pts);
  const painted = paint(ctx, w, h, withStoodField(pts, opts.stoodField, project), opts);
  if (ground) paintOutline(ctx, ground, opts);
  return painted;
}

/**
 * Paints {@code opts.stood} on a Leaflet host's context, when there is any.
 *
 * @param {{ctx: CanvasRenderingContext2D, w: number, h: number}} target the context, drawing in CSS
 *        px, and the map's width and height in CSS px
 * @param {function(object): number[]} project maps a place to its container {@code [x, y]}
 * @param {{stood?: Array<object>}} opts the host's options
 * @param {Array<{x: number, y: number, sc: *, rid: *}>} pts the field's projected points
 * @returns {boolean} whether anything was drawn
 */
function paintStoodOnTiles(target, project, opts, pts) {
  if (!opts.stood || !opts.stood.length) return false;
  return paintStandDownLayer(target, maskPoints(opts.stood, project), ratedMaskPoints(pts), opts);
}

/**
 * Metres-per-pixel at the map's centre, so a kernel radius can be set in real distance rather
 * than in pixels that mean a different thing at every zoom.
 *
 * @param {object} map a Leaflet map
 * @param {number} metres the radius to express in pixels
 * @param {number} [lo] lower clamp (default 34)
 * @param {number} [hi] upper clamp (default 240)
 * @returns {number} the radius in CSS px, clamped
 */
export function radiusFor(map, metres, lo, hi) {
  const c = map.getCenter();
  const mpp = (156543.03392 * Math.cos((c.lat * Math.PI) / 180)) / Math.pow(2, map.getZoom());
  return clamp(metres / mpp, lo == null ? 34 : lo, hi == null ? 240 : hi);
}
