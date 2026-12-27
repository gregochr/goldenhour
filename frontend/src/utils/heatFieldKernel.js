/**
 * The heat field's kernel: the field itself, its painter and the two hosts' shared plumbing.
 *
 * <p>Split out of `heatField.js` (code-quality plan, Phase 3), which still exports every name it
 * ever did. This module is the LOWEST of the `heatField*` family: it imports from no sibling, so
 * `heatFieldMasks.js`, `heatFieldContours.js` and `heatFieldDraw.js` can build on it without an
 * import cycle. It knows nothing about maps: give {@link field} screen-space points and it
 * returns the blended score field; {@link paint} composites that onto a 2d context. The history,
 * the deviations from the design bundle and the two performance rounds (the cull and the 3x3
 * spatial bucketing, both required) are recorded in `heatField.js`'s header.
 */

import { geoMercator } from 'd3-geo';
import { feature } from 'topojson-client';
import { BBOX, clamp, mean } from './heatGeometry.js';

/**
 * The local-peak radius as a fraction of the kernel radius R: a rated place's own score survives
 * within roughly this reach of its pin ({@link localPeak}), fading out by about R. 0.5 keeps a lone 4★ in a
 * ring of twenty low places clearly warm at the pin (full 4★) and back on the regional mean by the ring.
 */
export const LOCAL_PEAK_FRACTION = 0.5;

/** The Gaussian's weight at the lift's cutoff (6 rp2): subtracted so the lift reaches zero there. */
const PEAK_CUTOFF_WEIGHT = Math.exp(-6);

/** Cached UK land geometry, populated once by {@link load}. */
let LAND = null;

/** The in-flight {@link load}, so concurrent callers share one decode and one result object. */
let loading = null;

/**
 * The loaded UK land geometry, exposed so a caller can tell "the geometry has not arrived yet"
 * apart from the other reasons {@link drawGeo} declines — see its docs.
 *
 * @returns {object|null} the FeatureCollection, or null before {@link load} has resolved
 */
export function land() {
  return LAND;
}

/**
 * Buckets points by the kernel's cutoff distance, after culling to the frame plus the kernel's
 * reach — the spatial index {@link field} and {@link unknownMask} share, so the two can never
 * disagree about which points a cell can see.
 *
 * <p>The cull: the sum cuts off at d2 > 6R2, i.e. ~2.45R, so a location that cannot touch a
 * single cell must not cost one iteration per cell. The buckets are the cutoff distance wide, so
 * each cell sums only its 3x3 neighbourhood instead of the whole catalogue. This is what turns
 * O(cells x locations) into O(cells x local density) — without it 200 locations already stalled
 * a pan, and 1000 would be hopeless. The geometry depends only on {@code w}, {@code h},
 * {@code R} and {@code gp}, so two calls with the same four share one lattice.
 *
 * @param {Array<{x: number, y: number}>} pts points in CSS px of the target surface
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {number} R kernel radius in CSS px
 * @param {number} gp grid pitch in CSS px
 * @returns {{keep: Array<object>, B: number, bx0: number, by0: number, bw: number, bh: number,
 *           buckets: Array<?Array<object>>}} the kept points and their buckets
 */
export function bucketPoints(pts, w, h, R, gp) {
  const CUT = 2.45 * R;
  const m = CUT + gp;
  const keep = [];
  for (const p of pts) {
    if (p.x < -m || p.x > w + m || p.y < -m || p.y > h + m) continue;
    keep.push(p);
  }
  const B = Math.max(CUT, 1);
  const bx0 = -m;
  const by0 = -m;
  const bw = Math.ceil((w + 2 * m) / B) + 1;
  const bh = Math.ceil((h + 2 * m) / B) + 1;
  const buckets = new Array(bw * bh);
  for (const p of keep) {
    const bi = Math.floor((p.x - bx0) / B);
    const bj = Math.floor((p.y - by0) / B);
    if (bi < 0 || bj < 0 || bi >= bw || bj >= bh) continue;
    const k = bj * bw + bi;
    (buckets[k] || (buckets[k] = [])).push(p);
  }
  return { keep, B, bx0, by0, bw, bh, buckets };
}

/**
 * Hands {@code visit} every non-empty bucket in the 3x3 neighbourhood of the cell at
 * ({@code px}, {@code py}) — the bucket walk, shared by every sum over {@link bucketPoints}.
 *
 * @param {object} grid from {@link bucketPoints}
 * @param {number} px cell x in CSS px
 * @param {number} py cell y in CSS px
 * @param {function(Array<object>): void} visit called once per non-empty neighbouring bucket
 */
export function forNeighbours(grid, px, py, visit) {
  const { B, bx0, by0, bw, bh, buckets } = grid;
  const bi = Math.floor((px - bx0) / B);
  const bj = Math.floor((py - by0) / B);
  for (let dj = -1; dj <= 1; dj += 1) {
    for (let di = -1; di <= 1; di += 1) {
      const bjj = bj + dj;
      const bii = bi + di;
      if (bii < 0 || bjj < 0 || bii >= bw || bjj >= bh) continue;
      const list = buckets[bjj * bw + bii];
      if (list) visit(list);
    }
  }
}

/**
 * The kernel: accumulate every point's score into a blended field.
 *
 * <p>With `opts.localPeak` (default off; only the score-ramp hosts ask) the blended score is the regional mean,
 * lifted near a rated place toward that place's own score ({@link localPeak}, reach {@link LOCAL_PEAK_FRACTION} of R): a lone 4★ among many low places keeps a warm core
 * instead of dissolving into a grey 2.7★ mean. Coverage, confidence, focus and the bloom gate are unchanged; the
 * bloom reads the lifted score.
 *
 * <p>`conf` 0–1 is forecast confidence: lower desaturates and thins, so a day-4 guess cannot look
 * as authoritative as tonight. `focus` fades every other region almost to nothing.
 *
 * <p>`opts.bloom` builds a second, optional emissive layer keyed to SCORE rather than to the
 * ramp colour's own luminance. Fell F3a: the dark ramp ({@link STOPS_DARK} in `palette.js`) rises
 * in luminance with the score, so the best night is already its brightest colour and the bloom
 * no longer has an inversion to correct; it stays (D3) as the glow that lifts the warm end off
 * the slate land, and it is dark-theme only (F4 turns it off in light). A separate layer whose
 * alpha rises with the blended score leaves the ramp stops alone.
 *
 * @param {Array<{x: number, y: number, sc: number, rid: *}>} pts points in CSS px of the target surface
 * @param {number} w  surface width in CSS px
 * @param {number} h  surface height in CSS px
 * @param {{radius?: number, grid?: number, conf?: number, focus?: *, localPeak?: boolean, alpha?: number, desat?: number, bloom?: *,
 *          bloomFrom?: number, bloomA?: number, ramp?: function(number): number[],
 *          bloomRGB?: number[]}} [opts] dials. `ramp` maps a blended score to [r, g, b] (REQUIRED:
 *          the host passes `rampFor(theme).rgb`, so a host that forgot fails loudly instead of painting dark);
 *          `bloomRGB` is the bloom's colour (REQUIRED with `bloom`: `paletteFor(theme).bloom`, null in light, where
 *          the host does not ask for a bloom). Aurora passes its own ramp and glow (`auroraRamp.js`) through this
 *          same kernel.
 * @returns {{canvas: HTMLCanvasElement, bloom: HTMLCanvasElement|null, cols: number, rows: number,
 *           gp: number, n: number, unc: number, img: ImageData,
 *           bloomImg: ImageData|null}|null} the field, or null when nothing can contribute
 */
export function field(pts, w, h, opts) {
  opts = opts || {};
  const dials = fieldDials(w, opts);
  const { gp } = dials;
  const grid = bucketPoints(pts, w, h, dials.R, gp);
  const { keep } = grid;
  if (!keep.length) return null;
  const cols = Math.ceil(w / gp) + 1;
  const rows = Math.ceil(h / gp) + 1;
  const off = document.createElement('canvas');
  off.width = cols;
  off.height = rows;
  const octx = off.getContext('2d');
  const img = octx.createImageData(cols, rows);
  // Optional emissive layer — see this function's own doc comment for why it exists. Allocated
  // only on request: every non-bloom surface (still most of them, until P2 flips the call sites)
  // must not pay for a second ImageData it never reads.
  const bl = opts.bloom ? octx.createImageData(cols, rows) : null;
  sampleField(grid, { cols, rows, img, bl, dials, opts });
  octx.putImageData(img, 0, 0);
  let bloom = null;
  if (bl) {
    bloom = document.createElement('canvas');
    bloom.width = cols;
    bloom.height = rows;
    bloom.getContext('2d').putImageData(bl, 0, 0);
  }
  return {
    canvas: off, bloom, cols, rows, gp, n: keep.length, unc: dials.unc, img, bloomImg: bl,
  };
}

/**
 * The field's dials, resolved from {@code opts} once: confidence and its complement, the kernel
 * radius, the grid pitch, the ramp, the bloom colour and the peak alpha.
 *
 * @param {number} w surface width in CSS px
 * @param {object} opts {@link field}'s dials
 * @returns {{conf: number, unc: number, R: number, gp: number, ramp: Function, bc: number[],
 *           aMax: number}} the resolved dials
 */
function fieldDials(w, opts) {
  const conf = opts.conf == null ? 1 : clamp(opts.conf, 0, 1);
  const unc = 1 - conf;
  // No default ramp and no default bloom colour: a host that did not pass the theme's must fail here, loudly, not
  // paint the dark one on a light surface.
  if (typeof opts.ramp !== 'function') throw new TypeError('field: opts.ramp is required (rampFor(theme).rgb)');
  if (opts.bloom && !opts.bloomRGB) throw new TypeError('field: opts.bloomRGB is required with opts.bloom');
  return {
    conf,
    unc,
    R: opts.radius || Math.max(14, w * 0.085),
    gp: opts.grid || 4,
    ramp: opts.ramp,
    bc: opts.bloomRGB,
    aMax: (opts.alpha == null ? 206 : opts.alpha) * (1 - 0.34 * unc),
  };
}

/**
 * Walks every cell of the lattice, summing the weights of the points in its 3x3 bucket
 * neighbourhood, and hands each covered cell to {@link writeFieldCell}.
 *
 * @param {object} grid from {@link bucketPoints}
 * @param {{cols: number, rows: number, img: ImageData, bl: ?ImageData, dials: object,
 *          opts: object}} fc the lattice, the target images and the resolved dials
 */
function sampleField(grid, fc) {
  const { cols, rows, img, dials, opts } = fc;
  const { gp, R } = dials;
  const R2 = R * R;
  const rp2 = R2 * LOCAL_PEAK_FRACTION * LOCAL_PEAK_FRACTION;
  const peaks = !!opts.localPeak;
  // The candidates for one cell's lift, collected during the sum and reused across cells: no second bucket walk.
  const candPts = [];
  const candD2 = [];
  let cands = 0;
  let sw = 0;
  let sws = 0;
  let px = 0;
  let py = 0;
  let near = 0;
  // One closure for the whole walk, not one per cell: it reads the cell under the cursor off
  // `px`/`py` and adds to `sw`/`sws`.
  const accumulate = (list) => {
    for (const p of list) {
      const dx = px - p.x;
      const dy = py - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > R2 * 6) continue;
      let wt = Math.exp(-d2 / R2);
      const dimmed = opts.focus && p.rid !== opts.focus;
      if (dimmed) wt *= 1e-4;
      sw += wt;
      sws += wt * p.sc;
      if (peaks && !dimmed && d2 <= rp2 * 6) {
        candPts[cands] = p;
        candD2[cands] = d2;
        cands += 1;
        if (p.sc > near) near = p.sc;
      }
    }
  };
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      px = i * gp;
      py = j * gp;
      sw = 0;
      sws = 0;
      near = 0;
      cands = 0;
      forNeighbours(grid, px, py, accumulate);
      const k = (j * cols + i) * 4;
      if (sw < 0.02) {
        img.data[k + 3] = 0;
        continue;
      }
      const mean = sws / sw;
      let score = mean;
      if (near > mean) {
        for (let c = 0; c < cands; c += 1) score = Math.max(score, localPeak(mean, candPts[c].sc, candD2[c], rp2));
      }
      writeFieldCell(fc, k, score, sw);
    }
  }
}

/**
 * One point's local-peak candidate for a cell: the regional mean pulled toward the point's own score by a Gaussian
 * of the distance, `mean + w * (sc - mean)` with `w = (exp(-d2 / rp2) - e^-6) / (1 - e^-6)`: the Gaussian, rescaled
 * so it reaches exactly zero at the cutoff (no faint ring there). Only ever lifts: a point at or below the mean
 * returns the mean, and beyond 6 rp2 (about 2.45 Rp) it returns the mean unchanged, so far cells stay byte-identical to the
 * plain mean. A stood-down place (1★) or an unrated one therefore never lifts.
 *
 * @param {number} mean the cell's distance-weighted regional mean score
 * @param {number} sc the point's score
 * @param {number} d2 squared distance from the cell to the point, in CSS px squared
 * @param {number} rp2 the squared local-peak radius
 * @returns {number} the candidate score, never below {@code mean}
 */
export function localPeak(mean, sc, d2, rp2) {
  if (!(sc > mean) || d2 > rp2 * 6) return mean;
  return mean + ((Math.exp(-d2 / rp2) - PEAK_CUTOFF_WEIGHT) / (1 - PEAK_CUTOFF_WEIGHT)) * (sc - mean);
}

/**
 * Mixes a colour toward its grey mean.
 *
 * @param {number[]} c [r, g, b]
 * @param {number} amount 0-1, how far toward the mean
 * @returns {number[]} the new [r, g, b]
 */
function desaturate(c, amount) {
  const g = (c[0] + c[1] + c[2]) / 3;
  return [c[0] + (g - c[0]) * amount, c[1] + (g - c[1]) * amount, c[2] + (g - c[2]) * amount];
}

/**
 * Writes one covered cell: its colour (ramped, then thinned by uncertainty and by `opts.desat`),
 * its coverage-clamped alpha and, when the bloom layer exists, its bloom.
 *
 * @param {object} fc the lattice, as {@link sampleField}
 * @param {number} k the cell's offset into the image data
 * @param {number} s0 the cell's blended score
 * @param {number} sw the cell's summed weight
 */
function writeFieldCell(fc, k, s0, sw) {
  const { img, bl, dials, opts } = fc;
  let c = dials.ramp(s0);
  /* coverage clamp: warmth only where locations actually are, so empty ground stays empty
     instead of being coloured in by interpolation from thirty miles away */
  const cov = 1 - Math.exp(-sw / 1.15);
  if (dials.unc > 0) c = desaturate(c, 0.6 * dials.unc);
  if (opts.desat > 0) c = desaturate(c, opts.desat);
  img.data[k] = c[0];
  img.data[k + 1] = c[1];
  img.data[k + 2] = c[2];
  img.data[k + 3] = Math.round(clamp(cov, 0, 1) * dials.aMax);
  if (bl) writeBloomCell(fc, k, s0, cov);
}

/**
 * Writes one cell of the emissive bloom layer, keyed to SCORE rather than to the ramp colour.
 *
 * @param {object} fc the lattice, as {@link sampleField}
 * @param {number} k the cell's offset into the image data
 * @param {number} s0 the cell's blended score
 * @param {number} cov the cell's unclamped coverage
 */
function writeBloomCell(fc, k, s0, cov) {
  const { bl, dials, opts } = fc;
  const { bc } = dials;
  /* The gate stays at 3★ on the shared ramp, where the warm stops begin; 3★ is warm but flat
     (the gate is zero there) and the climb starts above 3. A ramp injected via `opts.ramp` (aurora, plan §4 #4) may
     pass its own `bloomFrom`. To stop a small surface washing out, cut `bloomBlur` in {@link paint}
     (which keeps the glow on the hot cores) rather than raise the gate or drop the strength.
     Exponent 1.2 starts the climb gently so a 3.2★ does not glow. */
  const g = opts.bloomFrom == null ? 3 : opts.bloomFrom;
  const t = Math.pow(clamp((s0 - g) / (5 - g), 0, 1), 1.2);
  bl.data[k] = bc[0];
  bl.data[k + 1] = bc[1];
  bl.data[k + 2] = bc[2];
  bl.data[k + 3] = Math.round(
    t * clamp(cov, 0, 1) * (opts.bloomA == null ? 190 : opts.bloomA) * dials.conf,
  );
}

/**
 * Draws the field, then its emissive bloom pass, into {@code ctx} — shared by the hard-clip and
 * soft-mask routes below {@link paint} so both draw the same two layers in the same order (the
 * bundle's `_blit` split, kept private: nothing outside {@link paint} needs it).
 *
 * <p>The bloom pass is additive (`globalCompositeOperation:'lighter'`; the light theme passes `opts.bloomComposite: 'multiply'`, a subtractive ink bloom) and drawn INSIDE the same
 * surface as the field it just drew, which is why it works where a blend against the basemap
 * tiles could not: the tile host's overlay canvas is a DOM sibling of the tile pane and is
 * cleared every frame, so a canvas-level blend against the tiles has nothing to composite
 * against (see the design bundle README, "The heat bloom (required on a dark ground)").
 *
 * @param {CanvasRenderingContext2D} ctx target context
 * @param {object} f the field returned by {@link field}
 * @param {{blur?: number, opacity?: number, bloomBlur?: number, bloomPasses?: Array<{blur: number, alpha: number}>}} opts
 *        {@link paint}'s own blur/opacity/bloomBlur dials, and `bloomPasses` (aurora only: overrides `bloomBlur` with explicit
 *        blur-px and alpha-factor passes) — not {@link field}'s, which this function never calls
 * @param {number} [k] multiplies every blur length. ⚠️ A `ctx.filter` blur is in the surface's BITMAP px and ignores
 *        the transform, so a caller painting on a surface smaller than its target (the soft route) passes
 *        surface scale / target scale, to keep the blur the same size on screen. Default 1.
 */
function blitField(ctx, f, opts, k = 1) {
  ctx.imageSmoothingEnabled = true;
  ctx.filter = `blur(${((opts.blur || 3) + f.unc * 2.6) * k}px)`;
  ctx.globalAlpha = opts.opacity == null ? 0.92 : opts.opacity;
  ctx.drawImage(f.canvas, 0, 0, f.cols, f.rows, 0, 0, f.cols * f.gp, f.rows * f.gp);
  if (f.bloom) {
    ctx.globalCompositeOperation = opts.bloomComposite || 'lighter';
    if (Array.isArray(opts.bloomPasses) && opts.bloomPasses.length > 0) {
      // The aurora's two-pass bloom (Fell F4c): each pass is its own blur radius (px of the bitmap it is painted on,
      // times `k`, plus the same uncertainty widening) and a factor on the layer's alpha, drawn in order, so a wide halo and a tight core stack.
      const base = ctx.globalAlpha;
      opts.bloomPasses.forEach((pass) => {
        ctx.filter = `blur(${(pass.blur + f.unc * 3) * k}px)`;
        ctx.globalAlpha = base * pass.alpha;
        ctx.drawImage(f.bloom, 0, 0, f.cols, f.rows, 0, 0, f.cols * f.gp, f.rows * f.gp);
      });
      ctx.globalAlpha = base;
      return;
    }
    ctx.filter = `blur(${((opts.blur || 3) * (opts.bloomBlur == null ? 2.4 : opts.bloomBlur) + f.unc * 3) * k}px)`;
    ctx.drawImage(f.bloom, 0, 0, f.cols, f.rows, 0, 0, f.cols * f.gp, f.rows * f.gp);
  }
}

/**
 * Masks the temp surface {@code tc} with a BLURRED fill of {@code opts.clipPath}, so the land
 * boundary feathers at the same rate the layer under it does. {@link paint}'s soft route, shared
 * with {@link paintUnknown}.
 *
 * <p>The mask is composed on its OWN surface and applied in a single destination-in — see
 * {@link paint}'s doc comment for why fill-then-stroke straight onto the field cannot do this job.
 *
 * @param {CanvasRenderingContext2D} tc the temp surface, already drawn into at scale {@code sx}
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {{sx: number, k?: number}} scale `sx`: the surface's px per CSS px; `k`: multiplies `clipSoft`, a
 *        bitmap-px blur (see {@link blitField}), default 1. `clipGrow`, `clipDx` and `clipDy` follow the
 *        transform and need no factor.
 * @param {{clipPath: *, clipSoft: number, clipGrow?: number, clipDx?: number,
 *          clipDy?: number}} opts the soft route's dials
 */
export function applySoftMask(tc, w, h, { sx, k = 1 }, opts) {
  const mk = document.createElement('canvas');
  mk.width = tc.canvas.width;
  mk.height = tc.canvas.height;
  const mc = mk.getContext('2d');
  mc.setTransform(sx, 0, 0, sx, 0, 0);
  mc.filter = `blur(${opts.clipSoft * k}px)`;
  mc.translate(opts.clipDx || 0, opts.clipDy || 0);
  mc.fillStyle = '#fff';
  mc.strokeStyle = '#fff';
  // clipGrow DILATES the mask by stroking the same path — a uniform band that follows the
  // coastline, absorbing a coarse coastline's survey error without inventing a shape. Unioning
  // discs at each location did the same job but drew visible circles offshore, because the
  // error is geographic and the disc would have to grow with zoom.
  if (opts.clipGrow > 0) {
    mc.lineWidth = opts.clipGrow * 2;
    mc.lineJoin = 'round';
    mc.lineCap = 'round';
    mc.stroke(opts.clipPath);
  }
  mc.fill(opts.clipPath);
  tc.globalCompositeOperation = 'destination-in';
  tc.globalAlpha = 1;
  tc.filter = 'none';
  tc.setTransform(1, 0, 0, 1, 0, 0);
  tc.drawImage(mk, 0, 0);
}

/**
 * Clips {@code ctx} to the caller's land by {@link paint}'s hard routes ({@code clipPath} slid by
 * {@code clipDx}/{@code clipDy}, else the {@code clip} callback), shared with
 * {@link paintUnknown}. The caller owns the surrounding save/restore.
 *
 * @param {CanvasRenderingContext2D} ctx target context
 * @param {{clipPath?: *, clipDx?: number, clipDy?: number, clip?: Function}} opts the clip dials
 */
export function applyHardClip(ctx, opts) {
  if (opts.clipPath) {
    const dx = opts.clipDx || 0;
    const dy = opts.clipDy || 0;
    ctx.translate(dx, dy);
    ctx.clip(opts.clipPath);
    ctx.translate(-dx, -dy);
  } else if (opts.clip) {
    ctx.beginPath();
    opts.clip(ctx);
    ctx.clip();
  }
}

/**
 * The soft route's temp surface: one px per CSS px at most, or the target's own size where `ctx.filter` is
 * unsupported (nothing would blur, so shrinking would only coarsen the mask edge) or the target is not larger.
 * The support test reads a fresh context, before anything has assigned `filter` to it.
 *
 * @param {HTMLCanvasElement} target the canvas the surface will be drawn back onto
 * @param {number} w target width in CSS px
 * @param {number} h target height in CSS px
 * @returns {{t: HTMLCanvasElement, tc: CanvasRenderingContext2D}} the surface and its context
 */
function softSurface(target, w, h) {
  const t = document.createElement('canvas');
  const tc = t.getContext('2d');
  const shrink = 'filter' in tc && target.width > w;
  t.width = shrink ? Math.round(w) : target.width;
  t.height = shrink ? Math.round(h) : target.height;
  return { t, tc };
}

/**
 * Paints a field into any 2d context, blurred and composited.
 *
 * <p>Three clip routes, in order of precedence:
 *
 * <ul>
 *   <li>{@code opts.clipPath} + {@code opts.clipSoft} — the SOFT mask route (P4's land clip). A
 *   hard clip gives a crisp edge against a blurred field, which reads as an artifact the moment
 *   the mask contains anything the eye knows should not be a sharp line — a perfect circle, or a
 *   coastline at a zoom where 1:50m survey error is visible. This route renders the field (and
 *   its bloom) to a temp surface, then masks it with a BLURRED fill of the same path so the
 *   boundary feathers at the same rate the field does. The mask is composed on its OWN surface —
 *   `mk` below — and applied to the temp surface in a SINGLE `destination-in` draw. Filling then
 *   stroking the SAME path directly onto the field with `destination-in` already set would make
 *   the two draws INTERSECT rather than union, which erases the land the dilation (`clipGrow`)
 *   was meant to extend and leaves only the dilation band. The temp surface and its mask are
 *   sized at no more than ONE px per CSS px (the field is blurred, so a DPR-2 backing store only
 *   costs time: blurring it was about half of every window step), then scaled back up onto the
 *   target; every blur length is multiplied by surface scale / target scale so it looks the same.
 *   Where `ctx.filter` is unsupported nothing blurs, so the surface stays full size rather than
 *   coarsening an unblurred mask edge. `clipPath` is treated as opaque
 *   throughout — handed only to `fill`/`stroke`/`clip`, never constructed or introspected, so it
 *   can be a `Path2D` in a browser or any object a caller's clip abstraction produces.</li>
 *   <li>{@code opts.clipPath} alone — the HARD clip route. `clipPath` lives in absolute pixel
 *   space, offset by {@code clipDx}/{@code clipDy}: the tile host builds one land mask per zoom
 *   and slides it, so the coast is a clip rather than a redraw every frame.</li>
 *   <li>{@code opts.clip} — a callback that lays a path into {@code ctx} itself (the geo host's
 *   usage, where d3 has already bound a `geoPath` to this exact context).</li>
 * </ul>
 *
 * @param {CanvasRenderingContext2D} ctx target context
 * @param {number} w surface width in CSS px
 * @param {number} h surface height in CSS px
 * @param {Array<object>} pts points, as {@link field}
 * @param {{clip?: Function, clipPath?: *, clipSoft?: number, clipGrow?: number, clipDx?: number,
 *          clipDy?: number, blur?: number, opacity?: number, bloomBlur?: number}} [opts] plus
 *        everything {@link field} takes
 * @returns {object|null} the field that was painted, or null when there was nothing to paint
 */
export function paint(ctx, w, h, pts, opts) {
  opts = opts || {};
  const f = field(pts, w, h, opts);
  if (!f) return null;
  if (opts.clipPath && opts.clipSoft) {
    const { t, tc } = softSurface(ctx.canvas, w, h);
    const sx = t.width / w;
    const k = t.width / ctx.canvas.width;
    tc.setTransform(sx, 0, 0, sx, 0, 0);
    blitField(tc, f, opts, k);
    applySoftMask(tc, w, h, { sx, k }, opts);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(t, 0, 0, w, h);
    ctx.restore();
    return f;
  }
  ctx.save();
  applyHardClip(ctx, opts);
  blitField(ctx, f, opts);
  ctx.restore();
  return f;
}

/**
 * Sizes a canvas for the display's pixel ratio and returns its 2d context.
 * DPR is capped at 2 — beyond that the extra pixels cost real time and buy nothing a blurred
 * field can show.
 *
 * @param {HTMLCanvasElement} cv the canvas to size
 * @param {number} w CSS px
 * @param {number} h CSS px
 * @returns {CanvasRenderingContext2D} the context, pre-scaled so callers draw in CSS px
 */
export function fit(cv, w, h) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = Math.round(w * dpr);
  const py = Math.round(h * dpr);
  // ⚠️ Guarded, because assigning `canvas.width` REALLOCATES and zeroes the backing store even when
  // the value is unchanged. The two static hosts call this on a resize and never noticed; P4's
  // Leaflet host calls it on every frame of a pan, where an unguarded write is ~19.8 MB of
  // allocate-and-memset per frame on a full-screen desktop map — about 1.2 GB/s at 60fps, before a
  // single pixel is drawn. The kernel's arithmetic is untouched: the assignments still happen
  // whenever the size genuinely changes, and `drawTiles` clears the canvas itself.
  if (cv.width !== px || cv.height !== py) {
    cv.width = px;
    cv.height = py;
  }
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * Loads the vendored UK land geometry, once. The prototype fetched world geometry from a CDN;
 * production's CSP allows no CDN, so the topology is generated by
 * `scripts/generate-uk-land.mjs` and committed. It is imported dynamically so it code-splits out
 * of the entry chunk. Filtering to the UK happens at generation time, not here.
 *
 * <p>The asset is in `src/assets/` rather than the repo's usual `public/` deliberately, and all
 * three reasons matter: only a `src/` asset can be dynamically imported at all, only it gets a
 * content hash, and only it rides the runtime `CacheFirst` `/assets/` route the PWA config
 * already defines. Moving it to `public/` would silently break all three.
 *
 * @returns {Promise<object>} a GeoJSON FeatureCollection of UK land; rejects if the asset chunk
 *          cannot be fetched, which callers must handle — an unhandled rejection here shows as a
 *          permanent loading state with no visible cause
 */
export function load() {
  if (LAND) return Promise.resolve(LAND);
  // Share the in-flight promise. Six thumbnails mount at once, and without this each one decodes
  // the topology separately and receives its OWN FeatureCollection — five of the six then holding
  // an object that is not the one `drawGeo` reads. The decode is cheap (~0.1 ms), so this is about
  // identity, not speed. A rejection clears the latch rather than latching failure forever, so a
  // caller that retries can succeed; the rejection itself propagates, because a silent null here
  // would leave every surface blank with nothing to report.
  if (loading) return loading;
  loading = import('../assets/uk-land-50m.json')
    .then((mod) => {
      const topo = mod.default || mod;
      LAND = feature(topo, topo.objects.countries);
      loading = null;
      return LAND;
    })
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
}

/**
 * A Mercator projection fitted to {@code fitTo} (default {@link BBOX}) with a 2px bleed, so the
 * coastline stroke is not clipped at the canvas edge.
 *
 * @param {number} w CSS px
 * @param {number} h CSS px
 * @param {object} [fitTo] a GeoJSON object to fit — a corner MultiPoint, never a ring
 * @returns {Function} the d3 projection
 */
export function proj(w, h, fitTo) {
  return geoMercator().fitExtent(
    [
      [-2, -2],
      [w + 2, h + 2],
    ],
    fitTo || BBOX,
  );
}

/**
 * The projected centroid of one region's spots, for a map label.
 *
 * @param {Array<{rid: *}>} spots
 * @param {*} rid the region key to select on
 * @param {Function} project maps a spot to an [x, y] screen point
 * @returns {number[]|null} [x, y], or null when the region has no spots
 */
export function centroid(spots, rid, project) {
  const ps = spots.filter((s) => s.rid === rid).map((s) => project(s));
  return ps.length ? [mean(ps, (p) => p[0]), mean(ps, (p) => p[1])] : null;
}
