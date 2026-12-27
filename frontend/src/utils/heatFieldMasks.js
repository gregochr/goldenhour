/**
 * The heat field's masks and hatching: the "not rated yet" hatch, the stand-down hatch, the
 * mask both are multiplied by, and the small point helpers the hosts share.
 *
 * <p>Split out of `heatField.js` (code-quality plan, Phase 3); that module still exports
 * {@code unknownMask}, {@code paintUnknown} and {@code paintStandDown}, the last two as thin
 * wrappers over {@link paintUnknownLayer} / {@link paintStandDownLayer} here. Built on
 * `heatFieldKernel.js` and never the other way round.
 */

import { clamp } from './heatGeometry.js';
import { STOOD_FIELD_SCORE } from './heatSpots.js';
import {
  applyHardClip, applySoftMask, bucketPoints, forNeighbours,
} from './heatFieldKernel.js';

/**
 * The unscored plate's hatch — spacing in CSS px, ink and line width.
 *
 * <p>CSS px rather than a fraction of the surface, so the texture reads the same on a 55px
 * six-across thumbnail and a 110px three-across one; a proportional gap would give the small
 * tile four lines and the large one four wider-spaced lines, which is a different mark rather
 * than the same mark at two sizes.
 *
 * <p>The ink is the coastline's own bone at a lower alpha (.18 against the stroke's .30) —
 * the hatch must read as part of the plate rather than as a second, competing coastline.
 */
const HATCH_GAP = 7;
const HATCH_LINE = 0.6;

/**
 * Rules a 45° hatch across the land plate, clipped to the coastline.
 *
 * <p><b>It marks "nothing was scored here", never "everything scored badly".</b> The two are
 * indistinguishable on an unhatched plate — the kernel returns null for an empty point set, so a
 * window nobody rated renders as bare geography, exactly as a window whose field happened to
 * paint nothing would. That blank was being read as a forecast: on a Plan strip where the verdict
 * word underneath comes from the briefing's own weather thresholds (which run the full horizon),
 * an unscored Saturday printed a confident "Poor" above an empty map beside a Thursday whose
 * identical "Poor" was 200 locations actually rated bad.
 *
 * <p>It is deliberately mute about WHY. The reason lives in the served verdict word and region
 * wording (the honesty filter words a blank by what the pipeline did: not scored at this range, a
 * travel day, a run that did not finish, or a weather stand-down) — all this plate sees is a
 * window with no ratings — so the mark says that and no more, and the strip's footer is where the
 * convention is named in words.
 *
 * @param {CanvasRenderingContext2D} ctx target context
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {Function} clip lays the land path into {@code ctx}, taking NO arguments — it is the
 *        caller's {@code geoPath}, which d3 has already bound to this context. {@code paint}'s
 *        {@code opts.clip} is handed {@code ctx} for the same job, and that is a public option
 *        whose arity is the caller's business; this one has a single call site and passing it an
 *        argument the arrow never declared claimed a contract nothing honours.
 * @param {{hatchGap?: number, hatchInk?: string, hatchLine?: number}} opts the hatch's dials
 */
export function hatchPlate(ctx, w, h, clip, opts) {
  ctx.save();
  ctx.beginPath();
  clip();
  ctx.clip();
  ruleHatch(ctx, w, h, opts);
  ctx.restore();
}

/**
 * Rules the 45° hatch across the whole {@code w}×{@code h} surface, unclipped — the mark itself,
 * shared by {@link hatchPlate} (clipped to the plate) and {@link paintUnknown} (masked to the
 * ground around unrated places).
 *
 * @param {CanvasRenderingContext2D} ctx target context, drawing in CSS px
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {{hatchGap?: number, hatchInk?: string, hatchLine?: number}} opts the hatch's dials
 */
function ruleHatch(ctx, w, h, opts) {
  // Floored at 1: a zero or negative gap does not draw a denser hatch, it hangs the render
  // thread. The option exists for the tests, and a shared kernel should not carry a loop a
  // caller can freeze the tab with.
  const gap = Math.max(1, opts.hatchGap || HATCH_GAP);
  ctx.beginPath();
  // 45°, drawn from below the left edge to beyond the right so both corners are covered: a line
  // starting at (x, h) ends at (x + h, 0), so the sweep has to begin a full height to the left.
  for (let x = -h; x < w; x += gap) {
    ctx.moveTo(x, h);
    ctx.lineTo(x + h, 0);
  }
  ctx.strokeStyle = opts.hatchInk || opts.palette.heat.hatchInk;
  ctx.lineWidth = opts.hatchLine || HATCH_LINE;
  ctx.stroke();
}

/** One isolated place's own peak coverage is 0.58; the mask's threshold sits a margin below it. */
const UNKNOWN_THRESHOLD = 0.45;

/**
 * The unknown-ground mask: how strongly each grid cell should carry the "not rated yet" hatch.
 *
 * <p>Per cell, over the places within the kernel's cutoff ({@code d² <= 6R²}), with the same
 * gaussian weight the field uses: {@code su} sums the UNRATED places, {@code sr} the RATED ones;
 * each is run through the field's own coverage clamp ({@code 1 - exp(-s / 1.15)}) to
 * {@code cu}/{@code cr}; then {@code a = clamp(cu / 0.45, 0, 1) * clamp(1 - cr / 0.45, 0, 1)}.
 * 0.45 is about one isolated place's own peak coverage (0.58) less a margin, so a lone unrated
 * place gets a solid disc, and a rated place suppresses the hatch where it stands — colour wins
 * at an overlap. Empty ground is 0: no places, no claim.
 *
 * <p>Shares {@link bucketPoints}/{@link forNeighbours} with {@link field}, so the two walk one
 * lattice. {@code opts.focus} multiplies every other region's weight by 1e-4, exactly as the
 * field's colour fades them, so a focused region's hatch fades with its colour.
 *
 * @param {Array<{x: number, y: number, rid: *}>} unrated unrated places in CSS px of the surface
 * @param {Array<{x: number, y: number, rid: *}>} rated rated places in CSS px of the surface
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {{radius?: number, grid?: number, focus?: *}} [opts] the field's radius, grid and focus
 * @returns {{cols: number, rows: number, gp: number, alpha: Float32Array}|null} per-cell mask in
 *          [0, 1], or null when no unrated place can reach the frame
 */
export function unknownMask(unrated, rated, w, h, opts) {
  opts = opts || {};
  const R = opts.radius || Math.max(14, w * 0.085);
  const R2 = R * R;
  const gp = opts.grid || 4;
  const ug = bucketPoints(unrated, w, h, R, gp);
  if (!ug.keep.length) return null;
  const rg = bucketPoints(rated, w, h, R, gp);
  const cols = Math.ceil(w / gp) + 1;
  const rows = Math.ceil(h / gp) + 1;
  const alpha = new Float32Array(cols * rows);
  let px = 0;
  let py = 0;
  let sum = 0;
  const accumulate = (list) => {
    for (const p of list) {
      const dx = px - p.x;
      const dy = py - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > R2 * 6) continue;
      let wt = Math.exp(-d2 / R2);
      if (opts.focus && p.rid !== opts.focus) wt *= 1e-4;
      sum += wt;
    }
  };
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      px = i * gp;
      py = j * gp;
      sum = 0;
      forNeighbours(ug, px, py, accumulate);
      const su = sum;
      sum = 0;
      forNeighbours(rg, px, py, accumulate);
      const sr = sum;
      const cu = 1 - Math.exp(-su / 1.15);
      const cr = 1 - Math.exp(-sr / 1.15);
      alpha[j * cols + i] = clamp(cu / UNKNOWN_THRESHOLD, 0, 1)
        * clamp(1 - cr / UNKNOWN_THRESHOLD, 0, 1);
    }
  }
  return { cols, rows, gp, alpha };
}

/**
 * Paints the "not rated yet" hatch around unrated places, UNDER the field and ABOVE the plate.
 *
 * <p>The hatch is ruled over the whole surface on a temp canvas, multiplied by the
 * {@link unknownMask} (upscaled with the field's OWN blur, {@code blur + (1 - conf) * 2.6}, so the
 * edge feathers at the colour's rate) in one {@code destination-in}, then drawn through the same
 * land clip the field takes: the soft route when {@code clipPath} + {@code clipSoft} are set, else
 * the hard ones. It honours {@code opts.focus} through the mask.
 *
 * <p>The implementation behind {@code paintUnknown} (which `heatField.js` exports with the
 * long-standing {@code (ctx, w, h, unrated, rated, opts)} signature): the surface travels as one
 * {@code target} so the layers stay inside the five-parameter limit.
 *
 * @param {{ctx: CanvasRenderingContext2D, w: number, h: number}} target the context, drawing in CSS
 *        px, and its surface width and height in CSS px
 * @param {Array<{x: number, y: number, rid: *}>} unrated unrated places, in CSS px
 * @param {Array<{x: number, y: number, rid: *}>} rated rated places, in CSS px
 * @param {object} [opts] what {@link paint} takes for its clip, plus {@code radius}, {@code grid},
 *        {@code blur}, {@code conf}, {@code focus}, the hatch dials and {@code opacity} (a factor
 *        on the final draw; absent is 1)
 * @returns {boolean} whether anything was drawn
 */
export function paintUnknownLayer(target, unrated, rated, opts) {
  opts = opts || {};
  const { w, h } = target;
  return paintMasked(target, unrated, rated, opts, (tc) => ruleHatch(tc, w, h, opts));
}

/**
 * The stand-down rule: an 8px pitch of 1.2px 45 degree lines in a cool grey, off the score ramp.
 *
 * @param {object} palette the host's palette (`paletteFor(theme)`)
 * @returns {{hatchGap: number, hatchLine: number, hatchInk: string}} the rule's dials
 */
function standRule(palette) {
  return { hatchGap: 8, hatchLine: 1.2, hatchInk: palette.heat.standHatchInk };
}

/**
 * Paints the stand-down hatch around the places a window stood down for the weather, UNDER the
 * field and ABOVE the plate (big-seas plan F3; docs/design/big-seas/README.md "Stand-down hatch").
 *
 * <p>The same projection-independent signature as {@code paintUnknown} (points already in CSS px,
 * no Leaflet {@code map}), so the Map and the Plan tab's d3 hosts share it. It differs in the
 * texture (a dark veil, `palette.heat.standFill`, then the {@link standRule} lines), in taking the disc radius
 * from {@code opts.standRadius} (the stood places' reach, not the field's), and in nothing else:
 * the mask is {@link unknownMask} with the stood places in place of the unrated ones, so a rated
 * place's colour wins where the two overlap, and the clip is the same soft land path.
 *
 * <p>The implementation behind {@code paintStandDown} (see {@link paintUnknownLayer}).
 *
 * @param {{ctx: CanvasRenderingContext2D, w: number, h: number}} target the context, drawing in CSS
 *        px, and its surface width and height in CSS px
 * @param {Array<{x: number, y: number, rid: *}>} stood stood places, in CSS px
 * @param {Array<{x: number, y: number, rid: *}>} rated rated places, in CSS px
 * @param {object} [opts] what {@link paintUnknownLayer} takes, plus {@code standRadius} (the disc
 *        radius in px; absent, the field's {@code radius})
 * @returns {boolean} whether anything was drawn
 */
export function paintStandDownLayer(target, stood, rated, opts) {
  opts = opts || {};
  const { w, h } = target;
  const merged = opts.standRadius ? { ...opts, radius: opts.standRadius } : opts;
  return paintMasked(target, stood, rated, merged, (tc) => {
    // The stand-down fill: a dark veil under the rule, so the hatch reads on any basemap.
    tc.fillStyle = opts.palette.heat.standFill;
    tc.fillRect(0, 0, w, h);
    ruleHatch(tc, w, h, standRule(opts.palette));
  });
}

/**
 * The shared body of {@link paintUnknown} and {@link paintStandDown}: ruled onto a temp canvas by
 * {@code rule}, multiplied by the {@link unknownMask} in one {@code destination-in}, then drawn
 * through the land clip.
 *
 * @param {{ctx: CanvasRenderingContext2D, w: number, h: number}} target the context and its surface
 * @param {Array<{x: number, y: number, rid: *}>} subject the places the layer is drawn around
 * @param {Array<{x: number, y: number, rid: *}>} rated rated places, which the mask yields to
 * @param {object} opts the options both layers take
 * @param {function(CanvasRenderingContext2D): void} rule draws the texture on the temp canvas
 * @returns {boolean} whether anything was drawn
 */
function paintMasked(target, subject, rated, opts, rule) {
  return paintMask(target, unknownMask(subject, rated, target.w, target.h, opts), opts, rule);
}

/**
 * The drawing half of {@link paintMasked}: a texture ruled by {@code rule}, multiplied by a ready-made
 * mask (the shape {@link unknownMask} returns) and drawn through the land clip. Split out so the
 * outside-your-sub-regions veil can supply its own mask and take the same blur, clip and opacity as
 * the hatches rather than a second copy of them.
 *
 * @param {{ctx: CanvasRenderingContext2D, w: number, h: number}} target the context and its surface
 * @param {?{cols: number, rows: number, gp: number, alpha: Float32Array}} m the mask, or null
 * @param {object} opts the options both layers take
 * @param {function(CanvasRenderingContext2D): void} rule draws the texture on the temp canvas
 * @returns {boolean} whether anything was drawn
 */
export function paintMask(target, m, opts, rule) {
  if (!m) return false;
  const { ctx, w, h } = target;
  const off = maskSource(m);
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const sx = W / w;
  const t = document.createElement('canvas');
  t.width = W;
  t.height = H;
  const tc = t.getContext('2d');
  tc.setTransform(sx, 0, 0, sx, 0, 0);
  rule(tc);
  const mk = blurredMask(off, m, { W, H, sx }, opts);
  tc.setTransform(1, 0, 0, 1, 0, 0);
  tc.globalCompositeOperation = 'destination-in';
  tc.drawImage(mk, 0, 0);
  const soft = Boolean(opts.clipPath && opts.clipSoft);
  if (soft) applySoftMask(tc, w, h, { sx }, opts);
  ctx.save();
  if (!soft) applyHardClip(ctx, opts);
  // The hatch is part of the field, so it takes the field's own opacity (the Map tab's zoom handover
  // and Ask's dim); absent, full strength, which is what the Plan hosts have always drawn.
  ctx.globalAlpha = opts.opacity == null ? 1 : clamp(opts.opacity, 0, 1);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(t, 0, 0, w, h);
  ctx.restore();
  return true;
}

/**
 * The mask as a one-cell-per-pixel canvas: white, with the cell's mask value as its alpha.
 *
 * @param {{cols: number, rows: number, alpha: Float32Array}} m the mask
 * @returns {HTMLCanvasElement} the mask canvas, {@code m.cols} by {@code m.rows}
 */
function maskSource(m) {
  const off = document.createElement('canvas');
  off.width = m.cols;
  off.height = m.rows;
  const octx = off.getContext('2d');
  const data = octx.createImageData(m.cols, m.rows);
  for (let k = 0; k < m.alpha.length; k += 1) {
    const o = k * 4;
    data.data[o] = 255;
    data.data[o + 1] = 255;
    data.data[o + 2] = 255;
    data.data[o + 3] = Math.round(m.alpha[k] * 255);
  }
  octx.putImageData(data, 0, 0);
  return off;
}

/**
 * The mask upscaled onto a surface-sized canvas with the field's OWN blur
 * ({@code blur + (1 - conf) * 2.6}), so the hatch's edge feathers at the colour's rate.
 *
 * @param {HTMLCanvasElement} off the mask canvas from {@link maskSource}
 * @param {{cols: number, rows: number, gp: number}} m the mask
 * @param {{W: number, H: number, sx: number}} size the backing store's size and scale
 * @param {{conf?: number, blur?: number}} opts the layer's dials
 * @returns {HTMLCanvasElement} the blurred, upscaled mask
 */
function blurredMask(off, m, size, opts) {
  const unc = 1 - (opts.conf == null ? 1 : clamp(opts.conf, 0, 1));
  const mk = document.createElement('canvas');
  mk.width = size.W;
  mk.height = size.H;
  const mc = mk.getContext('2d');
  mc.setTransform(size.sx, 0, 0, size.sx, 0, 0);
  mc.imageSmoothingEnabled = true;
  mc.filter = `blur(${(opts.blur || 3) + unc * 2.6}px)`;
  mc.drawImage(off, 0, 0, m.cols, m.rows, 0, 0, m.cols * m.gp, m.rows * m.gp);
  return mk;
}

/**
 * Points ready for the unknown layer from caller spots — projected, with only what the mask reads.
 *
 * @param {Array<object>} spots spots with {@code lat}, {@code lng}, {@code rid}
 * @param {function(object): number[]} project maps a spot to {@code [x, y]}
 * @returns {Array<{x: number, y: number, rid: *}>} mask points
 */
export function maskPoints(spots, project) {
  return (Array.isArray(spots) ? spots : []).map((s) => {
    const p = project(s);
    return { x: p[0], y: p[1], rid: s.rid };
  });
}

/**
 * The field's paint input: the rated points plus, when a host passes {@code opts.stoodField}, the
 * weather-stood places projected and scored {@link STOOD_FIELD_SCORE}. Used ONLY as the list
 * {@link paint} receives, never as the rated mask ({@code ratedMaskPoints}), so the stand-down and
 * unrated hatches still see only the places that were rated. Absent or empty returns {@code pts}
 * itself, so every host that never passes it paints exactly what it always did.
 *
 * @param {Array<object>} pts the projected rated points
 * @param {?Array<{lng: number, lat: number, rid: *}>} stoodField the stood places, or absent
 * @param {Function} project a place to {@code [x, y]}
 * @returns {Array<object>} the points to paint
 */
export function withStoodField(pts, stoodField, project) {
  if (!Array.isArray(stoodField) || !stoodField.length) return pts;
  const stoodPts = maskPoints(stoodField, project).map((p) => ({ ...p, sc: STOOD_FIELD_SCORE }));
  return pts.concat(stoodPts);
}

/**
 * The rated points' mask projection — only a place with a finite score takes part, because a
 * null-scored point is not a rating however it got into the point set.
 *
 * @param {Array<{x: number, y: number, sc: *, rid: *}>} pts the field's projected points
 * @returns {Array<{x: number, y: number, rid: *}>} the rated ones
 */
export function ratedMaskPoints(pts) {
  return pts.filter((p) => typeof p.sc === 'number' && Number.isFinite(p.sc));
}
