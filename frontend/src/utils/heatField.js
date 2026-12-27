/**
 * The heat field — ONE field kernel, two hosts.
 *
 * <p>The base port is from the design bundle's `docs/design/heat-map/heat-field.js`, close to
 * as-is. The algorithm is load-bearing and the deviations are enumerated in
 * `docs/engineering/heat-field-plan.md` §4.1: ES module exports instead of a `window.HeatField`
 * IIFE, inline `mean` instead of a `d3-array` import (three call sites, in `aspect` and
 * `centroid`), real `d3-geo`/`topojson-client` dependencies, a vendored topology instead of a CDN
 * fetch, `field()` additionally returning its `ImageData` so tests can assert cell values, and the
 * colour ramp living in `scoreRamp.js` so the canvas and the CSS cannot drift. Nothing else
 * changed in that base port — in particular no arithmetic did.
 *
 * <p>The bloom, soft-mask and `drawTiles` score-callback delta is forward-ported separately, from
 * the Map tab v2 bundle's own `docs/design/map-tab-v2/heat-field.js`, per
 * `docs/engineering/map-tab-v2-plan.md` §3 P1 — that plan section is this delta's own deviation
 * ledger (notably: `field()` additionally returns `bloomImg` alongside `bloom`, the same reason
 * the base port added `img`; and `paint()`'s `bloomBlur` honours an explicit `0` where the
 * bundle's `opts.bloomBlur||2.4` would not).
 *
 * <p>The kernel ({@link field}, {@link paint}) knows nothing about maps: give it screen-space
 * points and it returns the blended score field. The geo host ({@link drawGeo}) projects with
 * d3 and clips to real coastline for the static Plan thumbnails; the tile host
 * ({@link drawTiles}) projects with a Leaflet map and paints over the basemap. Both get the same
 * colour ramp by default (a host may inject its own through `opts.ramp`), the same coverage
 * clamp, the same confidence haze and the same cull, so the two surfaces can never drift in what
 * they mean.
 *
 * <p>Two performance rounds are baked in and both are required — the cull and the 3×3 spatial
 * bucketing. Without bucketing, 204 locations already stalled a pan (~4.5M inner-loop iterations
 * per frame). `heatField.test.js` pins the bucketed field against a brute-force accumulator for
 * exactly this reason: any "simplification" of the bucket walk has to keep that test green.
 *
 * <p>The code is split by job into four modules (code-quality plan, Phase 3), all under
 * `src/utils/`: `heatFieldKernel.js` (the field, its painter, the land geometry and the shared
 * plumbing; imports no sibling), `heatFieldMasks.js` (the unrated and stand-down hatches),
 * `heatFieldContours.js` (coverage, contours and the outside-your-sub-regions layers) and
 * `heatFieldDraw.js` (the two hosts). THIS module is the public face: it re-exports every name it
 * ever exported, so no importer changed, and it keeps the four functions whose long-standing
 * signatures take more than five parameters as thin wrappers over option-object implementations.
 */

import { drawGeoOn } from './heatFieldDraw.js';
import { coverageOf } from './heatFieldContours.js';
import { paintStandDownLayer, paintUnknownLayer } from './heatFieldMasks.js';

// Re-exported so the ported surface is unchanged and every existing caller — the strip, the row
// map, the tests — imports exactly what it always did. The definitions moved to `heatGeometry.js`
// only because they need no projection library, and a caller that wants a bounding box should not
// have to fetch `d3-geo` to get one. See that module's header.
export {
  aspect, BBOX, bbox, clamp, latLngBounds,
} from './heatGeometry.js';

// The colour helper is DEFINED in scoreRamp.js, which is where it belongs; re-exported so the
// ported surface still carries everything the prototype's two hosts alias off `HeatField`.
export { rgb } from './scoreRamp.js';

export {
  centroid, field, fit, land, load, paint, proj,
} from './heatFieldKernel.js';
export { unknownMask } from './heatFieldMasks.js';
export {
  contourLines, paintOutline, paintVeil, planOutsidePicks,
} from './heatFieldContours.js';
export {
  drawTiles, radiusFor, REACH_DESAT, REACH_FADE,
} from './heatFieldDraw.js';

/**
 * Paints the "not rated yet" hatch around unrated places, UNDER the field and ABOVE the plate.
 *
 * <p>The hatch is ruled over the whole surface on a temp canvas, multiplied by the
 * {@link unknownMask} (upscaled with the field's OWN blur, {@code blur + (1 - conf) * 2.6}, so the
 * edge feathers at the colour's rate) in one {@code destination-in}, then drawn through the same
 * land clip the field takes: the soft route when {@code clipPath} + {@code clipSoft} are set, else
 * the hard ones. It honours {@code opts.focus} through the mask.
 *
 * @param {CanvasRenderingContext2D} ctx target context, drawing in CSS px
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {Array<{x: number, y: number, rid: *}>} unrated unrated places, in CSS px
 * @param {Array<{x: number, y: number, rid: *}>} rated rated places, in CSS px
 * @param {object} [opts] what {@link paint} takes for its clip, plus {@code radius}, {@code grid},
 *        {@code blur}, {@code conf}, {@code focus}, the hatch dials and {@code opacity} (a factor
 *        on the final draw; absent is 1)
 * @returns {boolean} whether anything was drawn
 */
export function paintUnknown(ctx, w, h, unrated, rated, opts) {
  return paintUnknownLayer({ ctx, w, h }, unrated, rated, opts);
}

/**
 * Paints the stand-down hatch around the places a window stood down for the weather, UNDER the
 * field and ABOVE the plate (big-seas plan F3; docs/design/big-seas/README.md "Stand-down hatch").
 *
 * <p>The same projection-independent signature as {@link paintUnknown} (points already in CSS px,
 * no Leaflet {@code map}), so the Map and the Plan tab's d3 hosts share it. It differs in the
 * texture (a {@link STAND_FILL} veil, then the {@link STAND_RULE} lines), in taking the disc radius
 * from {@code opts.standRadius} (the stood places' reach, not the field's), and in nothing else:
 * the mask is {@link unknownMask} with the stood places in place of the unrated ones, so a rated
 * place's colour wins where the two overlap, and the clip is the same soft land path.
 *
 * @param {CanvasRenderingContext2D} ctx target context, drawing in CSS px
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {Array<{x: number, y: number, rid: *}>} stood stood places, in CSS px
 * @param {Array<{x: number, y: number, rid: *}>} rated rated places, in CSS px
 * @param {object} [opts] what {@link paintUnknown} takes, plus {@code standRadius} (the disc
 *        radius in px; absent, the field's {@code radius})
 * @returns {boolean} whether anything was drawn
 */
export function paintStandDown(ctx, w, h, stood, rated, opts) {
  return paintStandDownLayer({ ctx, w, h }, stood, rated, opts);
}

/**
 * Gaussian coverage of a set of places over a grid: per cell, {@code 1 - exp(-sum / 1.15)} of the
 * places' weights (the field's own clamp), the same lattice and cut-off as {@link unknownMask}.
 * {@code opts.focus} multiplies every other region's weight by 1e-4, as the field's colour does.
 *
 * @param {Array<{x: number, y: number, rid: *}>} points places in CSS px
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {number} radius the kernel radius in CSS px
 * @param {number} gp the grid pitch in CSS px
 * @param {*} [focus] a region key, or falsy for none
 * @returns {{cols: number, rows: number, gp: number, values: Float32Array, empty: boolean}}
 */
export function coverageGrid(points, w, h, radius, gp, focus) {
  return coverageOf(points, {
    w, h, radius, gp,
  }, focus);
}

/**
 * Host A: a static canvas with a d3 projection, clipped to real coastline (the Plan thumbnails
 * and the open row's field map).
 *
 * @param {HTMLCanvasElement} cv target canvas
 * @param {number} w CSS px
 * @param {number} h CSS px
 * @param {Array<{lat: number, lng: number, r: number[], rid: *}>} spots the catalogue
 * @param {number} win index into each spot's `r` scores
 * @param {object} [opts] `fit`, `sea`, `plate`, `stroke`, `line`, `focus`, `hatch`, `unrated` +
 *        everything {@link field} takes. `unrated` is the "not rated yet" places
 *        ({@code unratedPointsFor}'s shape): the ground around them is hatched, under the field and
 *        over the plate, so colour wins where a rated place is near — absent, nothing is drawn.
 *        `stood` (with `standRadius`, the disc radius in px) does the same for the weather-stood
 *        places ({@link paintStandDown}), painted straight after the unrated hatch.
 *        `stoodField` (same shape) blends those places into the colour at {@link STOOD_FIELD_SCORE}
 *        and nowhere else: never the rated mask, so the hatches are unchanged.
 *        `beyond` ({@code {points, unrated?, stood?, stoodField?}}, same shapes) is the faded layer of the
 *        places beyond the drive tier: its hatches ({@link REACH_FADE} opacity) go under the within
 *        hatches and its field (alpha x {@link REACH_FADE}, {@link REACH_DESAT}, no bloom) under the
 *        within field; the within lists are then the within places only. Absent, nothing changes.
 *        `hatch` rules {@link hatchPlate}'s no-data texture over the plate;
 *        it is the CALLER's claim that this window carries no scores, never inferred from an
 *        empty field — {@link field} also returns null when every point is culled outside the
 *        frame, which is a framing answer rather than an absence of data.
 * @returns {Function|null} the projection used, or null when it declines — which happens for
 *          THREE different reasons: no canvas, a box 20px or smaller in either dimension (a
 *          zero measure throws on `cv.width`), or {@link load} not yet resolved. P2's rAF
 *          retry must tell the last one apart from the others — a retry budget sized for a
 *          hidden pane's first measure can expire before the topology chunk arrives, leaving
 *          blank thumbnails with no further trigger. Use {@link land} to distinguish them.
 */
export function drawGeo(cv, w, h, spots, win, opts) {
  return drawGeoOn({
    cv, w, h, spots, win,
  }, opts);
}
