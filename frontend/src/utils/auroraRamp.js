/**
 * The aurora ramp — night slate through teal and aqua to a near-white mint, for an aurora night painted through
 * the shared heat kernel (`docs/engineering/aurora-heat-plan.md`, A1; spec
 * `docs/design/aurora-heat/README.md`, "Aurora ramp — port exactly"; stop 3 deviates, see {@link AURORA_STOPS}).
 *
 * <p>Why this is its own module and NOT a second list in `scoreRamp.js` (plan §4
 * #1): every score colour on the app reads `scoreRamp.js`, and an aurora window is an
 * <em>event-type</em> override of it, not a choice the reader makes, so it must not leak into the
 * Plan-tab overlay (which has no aurora field). The consumer — `MapView` — picks {@link AURORA_RAMP} when the window is an
 * aurora night and hands it down as props whose defaults are today's `scoreRamp` imports, so
 * nothing outside aurora mode can change.
 *
 * <p>Luminance rises monotonically with score, so on a dark basemap brightness alone ranks the
 * field, as the score ramp's now does (Fell F3a). 1★ stays a visible slate so "poor" is distinguishable from "no data".
 * ⚠️ Never use a ramp colour as TEXT; pick ink per fill for contrast
 * (`windowFirstSpots.readableInkOn(fillHex)` is the repo's helper for that).
 */

import { AURORA_BLOOM_RGB, AURORA_RAMP_GRADIENT, AURORA_RAMP_STOPS } from './palette.js';

/**
 * The five stops, lowest score first (`#3A4670 #245E80 #14968A #23E3B2 #C2FFEC`, Fell F4c, both themes). Luminance rises
 * strictly with score. Stop 3 (`#14968A`) takes DARK ink, 4.9:1 in the badge's `#0F172A` (5.08:1 in `#0E141B`), which `readableInkOn` picks; the older note about white ink
 * on a teal just under AA (the F3-era `#1F7F78` deviation from the design bundle) no longer applies. Stops 4 and 5 lean
 * aqua on purpose: the old greens sat 8.5 delta-E76 from the score ramp's peach under colour-blind vision, below the
 * repo's floor of 10; these are at least 16. Each entry is `[score, [r, g, b]]`.
 */
export const AURORA_STOPS = AURORA_RAMP_STOPS;

/**
 * The bloom the aurora field asks the kernel for: the glow colour, the gate, the strength and the two passes.
 * The 4 gate is aurora's own (Fell F4c; was 3.4) and the shared kernel gate stays 3 (plan §4 #4): this ramp rises
 * monotonically, so a higher gate leaves no dead band. `a` 153 is the 60% layer. `passes` is the kernel's
 * `opts.bloomPasses`: a wide 30px blur at full layer strength, then a 6px core at 35%, tuned so a 5-star core stays
 * mint and does not clip to white.
 */
export const AURORA_BLOOM = {
  rgb: AURORA_BLOOM_RGB,
  from: 4,
  a: 153,
  passes: [{ blur: 30, alpha: 1 }, { blur: 6, alpha: 0.35 }],
};

/**
 * A 1–5 aurora rating to an [r, g, b] triple, linearly interpolated between {@link AURORA_STOPS}
 * and clamped at both ends. A non-finite score resolves to the BOTTOM stop, never the top — the
 * rule `scoreRamp.rampRgb` states: an unknown reading must never render as the best one.
 *
 * @param {number} score 1–5; values outside the range clamp
 * @returns {number[]} [r, g, b], each 0–255 and integral
 */
export function auroraRampRgb(score) {
  const last = AURORA_STOPS.length - 1;
  const s = Number.isFinite(score)
    ? Math.max(AURORA_STOPS[0][0], Math.min(AURORA_STOPS[last][0], score))
    : AURORA_STOPS[0][0];
  let i = 0;
  while (i < last - 1 && s > AURORA_STOPS[i + 1][0]) i += 1;
  const [a, ca] = AURORA_STOPS[i];
  const [b, cb] = AURORA_STOPS[i + 1];
  const f = (s - a) / (b - a);
  return [0, 1, 2].map((k) => Math.round(ca[k] + (cb[k] - ca[k]) * f));
}

/**
 * The same ramp as an upper-case CSS hex string, for the DOM-side consumers.
 *
 * @param {number} score 1–5, clamped as {@link auroraRampRgb}
 * @returns {string} '#RRGGBB'
 */
export function auroraRampHex(score) {
  return `#${auroraRampRgb(score)
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`.toUpperCase();
}

/**
 * The ramp as a CSS horizontal gradient. The five stops are evenly spaced 1–5, so index and score
 * coincide and the percentages are the spec's literal 0/25/50/75/100.
 *
 * @returns {string} the spec's exact `linear-gradient(90deg,…)` value
 */
export function auroraRampGradientCss() {
  return AURORA_RAMP_GRADIENT;
}

/**
 * The aurora ramp as one object, so a consumer takes a single prop: `rgb` for the canvas kernel,
 * `hex` for markers, pins and chips, `gradientCss` for the legend and key.
 */
export const AURORA_RAMP = {
  rgb: auroraRampRgb,
  hex: auroraRampHex,
  gradientCss: auroraRampGradientCss,
};
