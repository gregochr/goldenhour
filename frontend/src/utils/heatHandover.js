/**
 * The field/marker handover band's pure math — extracted from `MapHeatLayer.jsx` at map-tab-v2-
 * plan.md §3 P10 into its own dependency-free module, so `MapView.jsx` can read the SAME fraction
 * for the Legend panel's "Field → Handing over → Locations" indicator WITHOUT eagerly pulling
 * `MapHeatLayer.jsx`'s own `heatField.js` import (`d3-geo`/`topojson-client`) into every mount's
 * bundle.
 *
 * <p>`MapHeatLayer.jsx` is imported behind a `lazy()` boundary specifically so the Plan-tab overlay
 * — which never needs the field at all — never downloads it (`MapView.jsx`'s own class doc: "the
 * boundary is load-bearing, not tidiness"). A statically-imported `fadeAt` from `MapHeatLayer.jsx`
 * (or from `heatField.js`, whose `clamp` the original definition read) would defeat that boundary
 * for every mount, overlay included — this module has no such import to drag along.
 *
 * <p>`MapHeatLayer.jsx` re-exports {@link fadeAt} so its own existing imports/tests are unaffected;
 * this file is the one definition, never two.
 */

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

/**
 * The handover band (D8): the zoom range across which the field gives way to the named locations.
 * Below {@link FADE_FROM} the question is WHERE — a county at a time, which is what a blended field
 * answers and what a wall of markers cannot. Above {@link FADE_TO} the question has become
 * WHICH, and a smear cannot answer which. The field does not vanish at the top: it settles to
 * {@link HEAT_FLOOR}, a faint wash, because the regional answer is still true at street level and
 * removing it entirely would make the two views feel like different maps.
 *
 * <p>⚠️ What it hands over TO is `MapLabels`' chips, which Heat mode draws at every zoom — never
 * the pre-v2 location markers (since deleted). {@link fadeAt}'s {@code markers} half once faded those
 * back in across this band. It is now the Legend indicator's progress fraction and nothing paints at
 * it.
 *
 * <p>Re-tuned at map-tab-v2-plan.md §3 P4 — {@code 10.4 → 12.0} and floor {@code 0.12}, from
 * {@code 10.6 → 12.2}/{@code 0.17} — co-tuned in the same commit as the radius re-tune and the land
 * clip (docs/design/map-tab-v2/README.md, "Field / label handover"): the old band was part of why
 * the field swam offshore.
 *
 * <p>Floor re-tuned {@code 0.12 → 0.35} on 2026-10-02 (owner report: at zoom ~12 over Hadrian's
 * Wall every chip read 3-4 stars yet the shading looked gone). 12% on the dark basemap is
 * invisible, and it stacked with `MapHeatLayer`'s radius cap shrinking the kernel at that zoom.
 * The band ({@link FADE_FROM}/{@link FADE_TO}) is unchanged.
 */
export const FADE_FROM = 10.4;
export const FADE_TO = 12.0;
export const HEAT_FLOOR = 0.35;
/**
 * The zoom at/above which the heat field drops its land clip (and with it the outside-your-sub-regions
 * veil and outline, which are statements about land). Shared so the Legend can say what is drawn.
 */
export const LAND_CLIP_MAX_ZOOM = 11.5;

/**
 * Where the map is in the handover, from its zoom.
 *
 * @param {number} zoom the map's current zoom
 * @param {number} [floor] the heat opacity the field settles to (default {@link HEAT_FLOOR}); the light theme passes its
 *          own (`palette.heatFloor`), because its field is thinner than dark's and 0.35 of it is no wash at all
 * @returns {{markers: number, heat: number}} the handover's own progress (0 → 1, read by the
 *          Legend panel's `Field → Handing over → Locations` indicator — no longer an opacity) and
 *          the heat opacity multiplier (1 → {@link HEAT_FLOOR}), across one band
 */
export function fadeAt(zoom, floor = HEAT_FLOOR) {
  const t = clamp((zoom - FADE_FROM) / (FADE_TO - FADE_FROM), 0, 1);
  return { markers: t, heat: 1 - (1 - floor) * t };
}
