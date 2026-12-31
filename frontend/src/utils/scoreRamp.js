import { STOPS_DARK, STOPS_LIGHT } from './palette.js';

/**
 * The v2 score ramp: one colour language for the heat field, the row maps, the strip swatches,
 * the map markers and the spot badges.
 *
 * <p>Why this module exists rather than a second copy of the stops in each consumer: the heat
 * field is painted on a canvas from JS numbers while pills and swatches are painted by CSS from
 * theme tokens, and those can desynchronise silently: nothing fails, the map just stops agreeing
 * with the badge beside it. So the hex literals live in `palette.js` ({@link STOPS_DARK}, the one
 * module that may hold a raw colour in JS) and this module turns them into colours.
 *
 * <p>Fell F3a: there is one ramp. The old verdict scale (red, amber, green) and the reader's
 * choice between it and a temperature scale are gone (`docs/engineering/fell-restyle-plan.md`, D3
 * and D4), along with the module-level mode switch that carried the choice. The eight stops are
 * the dark slate theme's ramp (`docs/design/fell-restyle/DECISIONS.md`, D3): luminance rises
 * steadily from 1 to 5 so the brightest colour is the best night, nothing below 3 is warm (3★ is the first
 * warm stop, a punt if you're keen; 4★ and up glow; a poor night fades into the slate land), and every stop takes black or white text at 4.5:1.
 * The light theme's list ({@link STOPS_LIGHT}) is served through `rampFor(theme)` (Fell F4).
 *
 * <p>Stand-down and no-data are not scores and are not on this ramp at all.
 */

export { rgb } from './palette.js';

/** Parses '#rrggbb' into [r, g, b]. */
function parseHex(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Constrains {@code v} to [{@code a}, {@code b}]. Private: heatField.js owns the exported one. */
function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

/** Lowest score the ramp is defined for; anything below clamps to it. Theme-invariant (both lists span 1 to 5). */
export const RAMP_MIN = STOPS_DARK[0].score;
/** Highest score the ramp is defined for; anything above clamps to it. Theme-invariant. */
export const RAMP_MAX = STOPS_DARK[STOPS_DARK.length - 1].score;

/**
 * Builds one theme's ramp from its stop list.
 *
 * <p>`rgb` is called once per grid cell by the heat kernel, so the per-stop [r, g, b] arrays are precomputed and the
 * function stays allocation-light. `gradientCss` positions each stop by its **score**, not its index: the stops are
 * deliberately uneven and the two disagree by up to 16 percentage points (the `2.2` stop belongs at 30% and index
 * positioning puts it at 14%), which would misplace the legend against the canvas it is a key for. Both legends read
 * this one string so the heat strip's footer and the map key can never disagree about what a colour means.
 *
 * @param {Array<{score: number, hex: string}>} stops lowest score first
 * @returns {Readonly<{hex: Function, rgb: Function, gradientCss: string, min: number, max: number}>} the ramp
 */
export function buildRamp(stops) {
  const stopRgb = stops.map((s) => parseHex(s.hex));
  const min = stops[0].score;
  const max = stops[stops.length - 1].score;
  /**
   * 1–5 score to [r, g, b], linearly interpolated between the stops and clamped at both ends.
   *
   * <p>A non-finite score resolves to the BOTTOM of the ramp, never the top. `clamp` alone does not do this:
   * `Math.max(1, Math.min(5, NaN))` is NaN, and a NaN then fails every `<=` test, so a segment search would fall out
   * of its loop and return the LAST stop, painting an undefined, NaN or missing score the same peach as a 5★ forecast.
   * An unknown reading must never render as the best one; under-reporting is the safe direction. Callers that mean
   * "no score" should not be calling the ramp at all.
   */
  const rgbAt = (score) => {
    const s = Number.isFinite(score) ? clamp(score, min, max) : min;
    // Locate the segment by walking rather than by falling out of a loop, so there is exactly one return.
    let i = 0;
    while (i < stopRgb.length - 2 && s > stops[i + 1].score) i += 1;
    const ca = stopRgb[i];
    const cb = stopRgb[i + 1];
    const f = (s - stops[i].score) / (stops[i + 1].score - stops[i].score);
    return [0, 1, 2].map((k) => Math.round(ca[k] + (cb[k] - ca[k]) * f));
  };
  // Upper case so a returned string is directly comparable with the stop literals.
  const hexAt = (score) => `#${rgbAt(score)
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`.toUpperCase();
  const span = max - min;
  const gradientCss = `linear-gradient(90deg, ${stops
    .map((stop) => `${stop.hex} ${(((stop.score - min) / span) * 100).toFixed(1)}%`)
    .join(', ')})`;
  return Object.freeze({
    hex: hexAt, rgb: rgbAt, gradientCss, min, max,
  });
}

/**
 * Both themes' ramps, built once. Exported so tests can see the light one; the app reads {@link rampFor}.
 */
export const RAMPS = Object.freeze({ dark: buildRamp(STOPS_DARK), light: buildRamp(STOPS_LIGHT) });

/** The ramp of a night's map, which is dark in both themes (night-nav-plan.md "Dark base"). */
export const nightRamp = () => RAMPS.dark;

/**
 * The score ramp under {@code theme}: `{hex(score), rgb(score), gradientCss, min, max}`, the same frozen object every
 * call so it is safe in an effect or memo dependency list. A painter calls `useTheme()` and passes the result down
 * (utils take the ramp as a parameter and have no default, so a host that forgot fails loudly instead of painting dark).
 * Anything but 'light' reads as dark.
 *
 * @param {'dark'|'light'} theme the resolved theme from `useTheme()`
 * @returns {Readonly<{hex: Function, rgb: Function, gradientCss: string, min: number, max: number}>} the ramp
 */
export function rampFor(theme) {
  return RAMPS[theme] ?? RAMPS.dark;
}

/**
 * Frozen piecewise raw-to-star tables for the two 0–100 metrics, verbatim from the design
 * handoff's reference kernel (`docs/design/temperature-scale/heat-field.js`). Each entry is
 * `[value, score]`; `starFromScore` interpolates linearly between the bracketing pair.
 *
 * <p>Replaces the linear `lo`/`hi` map ({@code scoreFromPercent}, deleted): both metrics are
 * <b>bimodal</b> — measured over 19,832 production evaluations, fiery peaks at 10–19 and again at
 * 70–79, golden at 20–29 and 70–79, both troughing at 50–59. No two-point linear map can spread a
 * bimodal population; under it 51% of fiery readings landed in the 1★ band and 72/85/100 all
 * rendered as 5★, a good evening and a great one painted identically.
 *
 * <p>Two properties are load-bearing and must not be "improved":
 *
 * <p><b>1. Frozen constants, not a running calibration.</b> Derived from one measurement and then
 * fixed — the same standing {@link STOPS_DARK}'s uneven spacing already has. Re-measure only to
 * check the physics has not moved; do not re-anchor per season, because that makes colour relative
 * to the population and a 3.0 must look like a 3.0 in every week.
 *
 * <p><b>2. Deliberately NOT even-occupancy spacing.</b> 70% of fiery readings sit below 30 and all
 * mean the same thing — don't bother — so they share 1.3 stars, while the top third of the range
 * holds ~15% of readings and every decision worth making, and gets 1.8. Heavy concentration in the
 * low bands is the intended outcome, not a defect to tune away.
 *
 * @see starFromScore
 */
export const ANCHORS = {
  fiery: [[0, 1], [20, 1.9], [35, 2.4], [50, 2.8], [60, 3.2], [72, 4], [85, 4.7], [100, 5]],
  golden: [[0, 1], [25, 1.9], [40, 2.4], [55, 3], [70, 3.8], [85, 4.6], [100, 5]],
};

/**
 * Maps a 0–100 metric reading onto the ramp's 1–5 score domain via {@link ANCHORS}'s frozen
 * piecewise table for the given metric, so a percentage-based reading can be judged on the ramp's
 * own scale: {@code scoreWord} cuts its words there, so a word and a colour cannot disagree. Returns
 * a number, not a colour — the ramp's `hex` and `rgb` already take a score, so this stays a pure
 * domain mapping; the reference kernel's equivalent (`rampScore`) composes the colour lookup in,
 * this app keeps the two separate on purpose.
 *
 * <p>⚠️ An unrecognised {@code metric} throws rather than silently falling back to `fiery`
 * (the reference kernel's `ANCHORS[metric] || ANCHORS.fiery`). The two tables disagree — at
 * v=80, fiery gives 4.43 and golden 4.33 — so a typo'd metric name would otherwise return a
 * plausible wrong answer with nothing failing.
 *
 * <p>⚠️ A non-finite {@code value} resolves to the BOTTOM of the ramp (1), never the top, matching
 * the ramp's own rule. `clamp(v, 0, 100)` alone does not give you this: `Math.max(0,
 * Math.min(100, NaN))` is `NaN`, which fails every `v <= x1` test in the interpolation loop below
 * and would fall out the bottom to the reference kernel's trailing `return 5` — painting a missing
 * reading as the ramp's hottest, most confident colour. An unknown reading must never render as
 * the best one; under-reporting is the safe direction.
 *
 * @param {number} value the metric's raw 0–100 reading
 * @param {'fiery'|'golden'} metric which anchor table to use
 * @returns {number} 1–5
 */
export function starFromScore(value, metric) {
  // Object.hasOwn, not bracket-access truthiness: `ANCHORS[metric]` walks the prototype chain,
  // so a metric string that happens to name an Object.prototype member ('toString',
  // 'constructor', 'hasOwnProperty', …) resolves to a truthy non-array value instead of
  // `undefined` — the guard below would then silently pass, the loop body would never execute
  // against that non-array 'anchors', and control would fall through to the trailing `return 5`,
  // exactly the unthrown top-of-ramp failure this function exists to prevent.
  if (!Object.hasOwn(ANCHORS, metric)) {
    throw new Error(`starFromScore: unknown metric '${metric}'`);
  }
  const anchors = ANCHORS[metric];
  if (!Number.isFinite(value)) {
    return 1;
  }
  const v = clamp(value, 0, 100);
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const [x0, y0] = anchors[i];
    const [x1, y1] = anchors[i + 1];
    if (v <= x1) {
      return y0 + (y1 - y0) * ((v - x0) / (x1 - x0));
    }
  }
  return 5;
}
