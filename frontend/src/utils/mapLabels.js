/**
 * The Map tab's label pass — pure logic only (map-tab-v2-plan.md §3 P8,
 * `docs/design/map-tab-v2/README.md` §6 "Labels — placement and density").
 *
 * <p>Everything here is projection-agnostic: a caller (`components/map/MapLabels.jsx`) does the
 * Leaflet projection (`map.latLngToContainerPoint`) and the DOM measurement (a label's real
 * `offsetWidth`/`offsetHeight`, which depends on the loaded font and the reader's text), then
 * hands this module already-projected, already-measured candidates. That split is what makes the
 * density ramp, the budget formula, the region "hottest" pick and the priority-order placement
 * pass testable without a browser — the same reason `labelPlacement.js` itself is a pure module
 * the DOM host merely calls into.
 *
 * <p>The four label kinds, in the priority order the README specifies (§6): home marker, ring
 * labels, region names, location chips. Each has its own candidate builder below and each
 * self-gates on zoom, so a caller can build the full priority-ordered item list by concatenating
 * all four builders' output unconditionally — a builder above its own zoom threshold simply
 * returns an empty array, contributing nothing.
 */

import { centroid } from './heatField.js';
import { clamp } from './heatGeometry.js';
import {
  MAP_NUDGES, mapDxOffsets, placeWithNudges,
} from './labelPlacement.js';
import { MAYBE_THRESHOLD, WORTH_IT_THRESHOLD, verdictWord } from './verdictWord.js';

/**
 * Re-exported for `MapLabels.jsx`, whose existing `from '../../utils/mapLabels.js'`
 * imports still resolve. The real module is `utils/verdictWord.js` — a leaf with no `d3-geo` import
 * — precisely so `MapCallout.jsx` can import {@link verdictWord} directly without also reaching
 * {@link centroid}'s `d3-geo`/`topojson-client` chain. See that file's doc for the full account of
 * why this module was the wrong home for it.
 */
export { MAYBE_THRESHOLD, WORTH_IT_THRESHOLD, verdictWord };

/**
 * The big-seas chips (big-seas plan F2) live in the leaf `utils/bigSeasChips.js` for the same reason:
 * `MapView` needs the chip list for the legend key without reaching `d3-geo`. Re-exported here so the
 * label pass's vocabulary stays in one place, including the collision tier order.
 */
export {
  BIG_SEAS_CHIP_MAX_ZOOM, NO_BIG_SEAS_CHIPS, bigSeasChipAriaLabel, bigSeasChipItems,
  bigSeasChipTipLines, dropProtectedBigSeasChips, labelTierOrder, selectedBigSeasFirst,
  withFallbackChips, withoutBigSeasDuplicates,
} from './bigSeasChips.js';

// ── Zoom thresholds (README "Zoom thresholds") ──────────────────────────────────────────────────

/** The home marker is placed below this zoom — README §6 priority order item 1. */
export const HOME_LABEL_MAX_ZOOM = 13;

/** Ring labels are placed below this zoom — the SAME gate `MapHeatLayer` draws the rings at. */
export const RING_LABEL_MAX_ZOOM = 10.6;

/** Region names are placed below this zoom — README §6 priority order item 3. */
export const REGION_LABEL_MAX_ZOOM = 11.2;

/**
 * Below this frame width a region uses its short/tiny form (README §6: "Short names below 430px
 * width"). Curated short names are decision D-11 (`docs/engineering/map-tab-v2-plan.md` §5) — this
 * phase only decides WHEN to shorten, via CSS truncation of the served name, not what to shorten
 * it TO.
 */
export const REGION_TINY_FRAME_WIDTH = 430;

// ── Chip density (README "Density ramps with zoom") ─────────────────────────────────────────────

const BUDGET_MIN = 6;
const BUDGET_MAX = 60;
const BUDGET_ZOOM_BASE = 8.6;
const BUDGET_PER_ZOOM = 11;

/**
 * {@code clamp(6 + (zoom - 8.6) * 11, 6, 60)}, rounded — the README's own formula, verbatim. The
 * measured "hole" the README warns against (13 named spots in view at county scale, only 2
 * labelled) was a STEP function from "one per region" straight to "all of them"; this is the
 * continuous ramp that replaced it, and {@code mapLabels.test.js}'s density suite exists
 * specifically to catch that step from ever coming back.
 *
 * @param {number} zoom the map's current zoom (fractional — `zoomSnap: 0` on the tab)
 * @returns {number} how many IN-VIEW chips to offer the placer, before the best-per-region
 *          candidates that are ALWAYS added on top (see {@link chipCandidates})
 */
export function chipBudget(zoom) {
  return Math.round(clamp(BUDGET_MIN + (zoom - BUDGET_ZOOM_BASE) * BUDGET_PER_ZOOM, BUDGET_MIN, BUDGET_MAX));
}

// ── Region names ─────────────────────────────────────────────────────────────────────────────────

/** The mean of only the FINITE values in {@code values}; 0 when there are none (matches d3.mean's
 * own "ignore non-numeric, then `|| 0`" idiom the bundle used — an unrated region reads as the
 * coldest one, never as hottest by default). */
function meanFinite(values) {
  const finite = values.filter((v) => Number.isFinite(v));
  return finite.length ? finite.reduce((a, b) => a + b, 0) / finite.length : 0;
}

/**
 * The region with the highest mean rating over {@code spots} — README §6: "the highest-average
 * region gets `#EDF2F7`". Ties resolve to whichever region {@code Set} iteration meets first
 * (insertion order), matching the bundle's own {@code reduce} — not specified further because two
 * regions averaging EXACTLY the same score is not a case the design distinguishes.
 *
 * @param {Array<{rid: string, rating: ?number}>} spots
 * @returns {?string} the hottest region's name, or null for an empty catalogue
 */
export function hottestRegion(spots) {
  const rids = [...new Set(spots.map((s) => s.rid))];
  if (rids.length === 0) return null;
  return rids.reduce((best, rid) => {
    const avg = meanFinite(spots.filter((s) => s.rid === rid).map((s) => s.rating));
    const bestAvg = meanFinite(spots.filter((s) => s.rid === best).map((s) => s.rating));
    return avg > bestAvg ? rid : best;
  }, rids[0]);
}

/**
 * Region-name label candidates — one per distinct region in {@code spots}, at that region's
 * projected centroid (README §6: "Placed at the pixel centroid of that region's visible
 * locations" — over the FILTERED pool, i.e. {@code spots} as handed in, never bounds-filtered:
 * the bundle's own `pool()`, not a second "in view" test).
 *
 * <p>Self-gates on {@code zoom} — returns {@code []} at/above {@link REGION_LABEL_MAX_ZOOM}, so a
 * caller may call this unconditionally when assembling the priority-ordered item list.
 *
 * @param {Array<{rid: string, rating: ?number}>} spots the filtered pool
 * @param {Function} project {@code (spot) => [x, y]} — a projected point in frame px
 * @param {number} zoom the map's current zoom
 * @returns {Array<{key: string, rid: string, x: number, y: number, hot: boolean}>}
 */
export function regionLabelItems(spots, project, zoom) {
  if (zoom >= REGION_LABEL_MAX_ZOOM) return [];
  const hot = hottestRegion(spots);
  const rids = [...new Set(spots.map((s) => s.rid))];
  const items = [];
  for (const rid of rids) {
    const at = centroid(spots, rid, project);
    if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue;
    items.push({
      key: `region:${rid}`, rid, x: at[0], y: at[1], hot: rid === hot,
    });
  }
  return items;
}

/**
 * The "stood down · cause" region labels (big-seas plan F3): one per qualified region, at the
 * projected centroid of its STOOD places, tier and zoom gate those of {@link regionLabelItems}.
 * Each carries the ordinary region label's key, so {@link withStandDownLabels} can replace it.
 *
 * @param {Array<{rid: string, cause: string, points: Array<object>}>} regions the qualified regions
 *        ({@code utils/mapStandDown.js standDownRegions})
 * @param {Function} project {@code (spot) => [x, y]} — a projected point in frame px
 * @param {number} zoom the map's current zoom
 * @returns {Array<{key: string, rid: string, x: number, y: number, hot: boolean, standDown: string}>}
 */
export function standDownRegionItems(regions, project, zoom) {
  if (zoom >= REGION_LABEL_MAX_ZOOM) return [];
  const items = [];
  for (const region of Array.isArray(regions) ? regions : []) {
    const at = centroid(region.points, region.rid, project);
    if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue;
    items.push({
      key: `region:${region.rid}`, rid: region.rid, x: at[0], y: at[1], hot: false, standDown: region.cause,
    });
  }
  return items;
}

/**
 * The region label list with each stood-down region's label REPLACING that region's ordinary one.
 *
 * @param {Array<{key: string}>} ordinary {@link regionLabelItems}' output
 * @param {Array<{key: string}>} standDown {@link standDownRegionItems}' output
 * @returns {Array<object>} the combined list
 */
export function withStandDownLabels(ordinary, standDown) {
  if (!standDown.length) return ordinary;
  // In place by key: the stood label takes the ordinary label's slot, so the greedy pass meets it at
  // the same priority and the region order is unchanged. Only a stood label with no ordinary
  // counterpart (every place of its region stood down) is appended.
  const byKey = new Map(standDown.map((it) => [it.key, it]));
  const used = new Set();
  const merged = ordinary.map((it) => {
    const swap = byKey.get(it.key);
    if (!swap) return it;
    used.add(it.key);
    return swap;
  });
  return [...merged, ...standDown.filter((it) => !used.has(it.key))];
}

// ── Home marker ──────────────────────────────────────────────────────────────────────────────────

/**
 * The home-marker label candidate — README §6 priority order item 1: "every drive time and
 * leave-by on this screen is measured from it." Self-gates on {@code zoom}.
 *
 * @param {{x: number, y: number}} homePoint the home coordinate, already projected to frame px
 * @param {number} zoom the map's current zoom
 * @returns {Array<{key: 'home', x: number, y: number}>} zero or one item — an array so it
 *          concatenates directly with the other three candidate lists
 */
export function homeLabelItems(homePoint, zoom) {
  if (zoom >= HOME_LABEL_MAX_ZOOM) return [];
  return [{ key: 'home', x: homePoint.x, y: homePoint.y }];
}

// ── Ring labels ──────────────────────────────────────────────────────────────────────────────────

/** "25 mi" — deliberately a tiny LOCAL formatter, the same call the since-deleted `WindowRowFieldMap.jsx` makes for
 * the identical reason (its own comment): there is no shared distance-formatting vocabulary to
 * reuse, and a plain distance is answerable from the authored mile constant alone. */
function formatMiles(mi) {
  return `${mi} mi`;
}

/**
 * Ring-label candidates — README §6 priority order item 2: {@code "45 min"}/{@code "1h 30"}, one
 * per ring tier, positioned {@code x = home.x + 26} with a {@code y > 10 && y < frameHeight - 10}
 * keep-in (the bundle's own pre-filter, so a ring whose circle has scrolled almost off the top or
 * bottom does not plant a label off-screen for the placer to reject anyway).
 *
 * <p>Text is a DISTANCE by default and a DURATION only when {@code reachMeasured} — the same rule
 * the since-deleted {@code WindowRowFieldMap}'s own ring labels apply, using the app's real
 * {@code formatDriveDuration} (not the bundle's bare {@code "1h 30"} string) so the two surfaces'
 * duration text can never drift apart.
 *
 * <p>Self-gates on {@code zoom} — the SAME {@link RING_LABEL_MAX_ZOOM} {@code MapHeatLayer} draws
 * the rings below, so a label can never survive its own ring going dark.
 *
 * @param {object} args
 * @param {{x: number, y: number}} args.homePoint home, already projected to frame px
 * @param {number} args.zoom the map's current zoom
 * @param {Array<{mi: number, minutes: number, r: number}>} args.ringsWithRadius
 *        {@code utils/reachRings.RING_TIERS} plus each tier's own projected radius in px — the
 *        SAME radius {@code MapHeatLayer} drew the circle at, so a label always sits on its ring
 * @param {number} args.frameHeight
 * @param {boolean} args.reachMeasured whether a real drive time gated this screen's reach lens
 * @param {Function} [args.formatDuration] {@code (minutes) => string}. Defaults to
 *        {@code String(minutes)} so this module carries no hard dependency on
 *        {@code utils/briefingDisplay.js}; the real host always passes
 *        {@code formatDriveDuration}.
 * @returns {Array<{key: string, x: number, y: number, text: string}>}
 */
export function ringLabelItems({
  homePoint, zoom, ringsWithRadius, frameHeight, reachMeasured, formatDuration = String,
}) {
  if (zoom >= RING_LABEL_MAX_ZOOM) return [];
  const items = [];
  for (const ring of ringsWithRadius) {
    const y = homePoint.y - ring.r;
    if (y <= 10 || y >= frameHeight - 10) continue;
    items.push({
      key: `ring:${ring.mi}`,
      x: homePoint.x + 26,
      y,
      text: reachMeasured ? formatDuration(ring.minutes) : formatMiles(ring.mi),
    });
  }
  return items;
}

// ── Location chips ───────────────────────────────────────────────────────────────────────────────

/**
 * The ordered, density-ramped chip SELECTION — which spots even get offered to the placer, and in
 * what order, before the placer's own collision pass does the final arbitration (README §6
 * "Density ramps with zoom"; the selected location's own guarantee is folded in here too, per the
 * priority-order paragraph: "the selected location always gets its chip").
 *
 * <p>Sorted best score first, then TIDE ALIGNMENT, then nearest (missing values sort last in every
 * tier — README: "so when space runs out it is always the weakest names that go"). Among equal
 * stars, the location whose water this window is the one this spot WANTS is worth the drive, so it
 * is also the one that keeps its label when space runs out (bundle rev 2's tide-chip tweak,
 * mirroring {@code map-tab-v2.js}'s own {@code tideFit(b,e)?1:0)-(tideFit(a,e)?1:0)} rule) — moved
 * from the on-the-light axis onto the served PREFERENCE axis by the tide-window increment (T4,
 * tide-window-plan.md §3): {@code tideTier === 'match'} (good water, timed or not), not {@code onTheLight}, is the fact worth
 * a label now (§1 #6/§5 #3 — the two axes disagree exactly where this tiebreak matters). ⚠️ A
 * {@code 'miss'} does NOT sort below a spot with no tide fact at all — this key only ever PROMOTES
 * a match; a miss falls through to the drive-time tiebreak like every other tier, never demoted
 * below the rest (plan §3 T4 item 3, "dimmed, not dropped" applied to the label budget itself). The
 * best-in-region candidate for EVERY region is always included, from the FULL {@code spots} list,
 * not the in-view subset — "a named region always contains a named destination." The in-view
 * subset is then capped at {@link chipBudget}. In-view spots carrying {@code topicMarks} (the places a
 * selected hot topic marks) come after the region guarantee and before that cap, all of them, outside
 * the budget; the order overall is Ask picks, the selected location, region bests, marked spots, then
 * the budgeted rest. Identity is the location NAME (this catalogue's
 * stable join key — {@code utils/heatSpots.js}'s own convention), so a duplicate spot object can
 * never appear twice.
 *
 * @param {object} args
 * @param {Array<object>} args.spots the filtered pool (every field {@code chipCandidates} reads:
 *        {@code name, rid, rating, tideTier, driveMinutes})
 * @param {?Set<string>} [args.inViewNames] names currently inside the map's bounds. Null/undefined
 *        treats every spot as in view (a caller with no bounds yet, e.g. before the first
 *        {@code moveend}) — the safe direction is to offer more candidates, never fewer, since the
 *        placer's own collision pass still does the real arbitration.
 * @param {number} args.zoom the map's current zoom, for {@link chipBudget}
 * @param {?string} [args.selectedName] the selected location's name — always kept, and always
 *        moved to the FRONT of the returned order, so a caller can rely on
 *        {@code result[0] === selected} whenever a selection exists and survived the filters —
 *        unless Ask PhotoCast's picks are on the map (a spot with {@code askPick}), which go before
 *        everything, the selection included, and are always offered.
 * @returns {Array<object>} the ordered subset of {@code spots} to offer the placer
 */
export function chipCandidates({
  spots, inViewNames = null, zoom, selectedName = null,
}) {
  const sorted = [...spots].sort((a, b) => {
    const ra = Number.isFinite(a.rating) ? a.rating : -Infinity;
    const rb = Number.isFinite(b.rating) ? b.rating : -Infinity;
    if (rb !== ra) return rb - ra;
    const ta = a.tideTier === 'match' ? 1 : 0;
    const tb = b.tideTier === 'match' ? 1 : 0;
    if (tb !== ta) return tb - ta;
    const da = Number.isFinite(a.driveMinutes) ? a.driveMinutes : Infinity;
    const db = Number.isFinite(b.driveMinutes) ? b.driveMinutes : Infinity;
    return da - db;
  });

  const inView = inViewNames ? sorted.filter((s) => inViewNames.has(s.name)) : sorted;
  const budget = chipBudget(zoom);

  const bestPerRegion = new Map();
  for (const spot of sorted) {
    if (!bestPerRegion.has(spot.rid)) bestPerRegion.set(spot.rid, spot);
  }

  const seen = new Set();
  const shown = [];
  const addUnique = (spot) => {
    if (!spot || seen.has(spot.name)) return;
    seen.add(spot.name);
    shown.push(spot);
  };
  for (const spot of bestPerRegion.values()) addUnique(spot);
  // ⚠️ The places the selected hot topics mark (topic-ring-names-plan.md §5 A1): every one IN VIEW is
  // offered, after the region guarantee above and ahead of the ordinary budget, and does not spend that
  // budget (the ordinary slice below skips them). An out-of-view marked place is not offered; the
  // placer's collision pass still arbitrates, so a crowd names what fits and zooming in names the rest.
  for (const spot of inView) if (spot.topicMarks) addUnique(spot);
  // ⚠️ The places inside a picked-out warning (`warnIn`, weather-warnings-plan.md section 16.6) are offered exactly as
  // the marked ones are: every one in view, outside the budget, which the ordinary slice below does not spend on them.
  // Without this a low-rated covered place would have no chip to stand out and the budget would go to faded ones.
  for (const spot of inView) if (spot.warnIn) addUnique(spot);
  for (const spot of inView.filter((s) => !s.topicMarks && !s.warnIn).slice(0, budget)) addUnique(spot);

  if (selectedName != null) moveSelectedFirst(shown, sorted, selectedName);
  return withPicksFirst(sorted, shown);
}

/** Puts the selected spot at the front of {@code shown}, in place, whether or not it was offered. */
function moveSelectedFirst(shown, sorted, selectedName) {
  const idx = shown.findIndex((s) => s.name === selectedName);
  if (idx >= 0) shown.splice(idx, 1);
  const selectedSpot = sorted.find((s) => s.name === selectedName);
  if (selectedSpot) shown.unshift(selectedSpot);
}

/**
 * ⚠️ Ask PhotoCast's picks (F3, plan §2.7) go FIRST — ahead of the selected location too, which is
 * the one thing {@link chipCandidates} otherwise promises about order — and are all offered, in view or not
 * and whatever the budget says: the answer named them, and the greedy pass that follows gives an
 * earlier item its space regardless of what a later one would have preferred. The chosen pick leads
 * the others, then rank order. A spot is a pick by carrying `askPick`; identity is still the name.
 * With no pick, {@code shown} itself comes back.
 */
function withPicksFirst(sorted, shown) {
  const picks = sorted.filter((s) => s.askPick);
  if (picks.length === 0) return shown;
  picks.sort((a, b) => (Number(b.askPick.selected === true) - Number(a.askPick.selected === true))
    || (a.askPick.rank - b.askPick.rank));
  const pickNames = new Set(picks.map((s) => s.name));
  return [...picks, ...shown.filter((s) => !pickNames.has(s.name))];
}

/**
 * The ordinary chips to offer a place whose big-seas chip failed to place: {@link chipCandidates}
 * over the FULL pool (so the density budget, the in-view filter and the ranking apply exactly as for
 * any ordinary chip), restricted to the suppressed places. A low-ranked structure at a low zoom gets
 * none, as it would not have had a chip without the big-seas chip either.
 *
 * @param {object} args {@link chipCandidates}' arguments, over the unsuppressed pool
 * @param {Set<string>} args.suppressedNames the places a big-seas chip stands for
 * @returns {Array<object>} the candidate spots, in ranking order
 */
export function fallbackChipSpots({ suppressedNames, ...rest }) {
  if (suppressedNames.size === 0) return [];
  return chipCandidates(rest).filter((spot) => suppressedNames.has(spot.name));
}

// ── Stood-down place labels ─────────────────────────────────────────────────────────────────────────

/**
 * A stood-down place is named from this zoom up: exactly where the region stand-down labels stop
 * ({@link REGION_LABEL_MAX_ZOOM}), so a reader sees the region's name or the places', never neither.
 */
export const STOOD_PLACE_LABEL_MIN_ZOOM = REGION_LABEL_MAX_ZOOM;

/**
 * The stood-down places to offer the placer: the zoom gate, the SAME unpadded in-view test chips use,
 * a de-dup against the places that already have a chip, and the density budget the ordinary chips
 * left over. A pure filter over {@code stoodPlaces}, which arrive pre-sorted (drive time, then name);
 * it rates and thresholds nothing.
 *
 * <p>The selected place is exempt from the zoom gate, the view test and the budget, and leads the list, so
 * a stood label never unmounts under the reader; only the de-dup still applies.
 *
 * @param {object} args
 * @param {Array<{key: string, name: string, lat: number, lng: number}>} args.stoodPlaces the places the
 *        hatch paints, pre-sorted
 * @param {number} args.zoom the map's current zoom
 * @param {?{contains: Function}} [args.bounds] the map's bounds; null treats every place as in view
 * @param {?Set<string>} [args.takenKeys] {@code heatSpotKey}s of places that already carry a chip
 * @param {number} args.budgetLeft how many more labels the density budget allows
 * @param {?string} [args.selectedName] the selected place's name
 * @param {?Set<string>} [args.warnNames] the places inside a picked-out warning: the ones in view are offered outside
 *        the budget (still behind the zoom gate), as {@link chipCandidates} offers a covered ordinary chip
 * @returns {Array<object>} the stood places to measure and place, in priority order
 */
export function stoodPlaceCandidates({
  stoodPlaces, zoom, bounds = null, takenKeys = null, budgetLeft, selectedName = null, warnNames = null,
}) {
  if (!Array.isArray(stoodPlaces) || stoodPlaces.length === 0) return [];
  const free = stoodPlaces.filter((p) => !takenKeys || !takenKeys.has(p.key));
  // The selection is picked out first and exempt from the zoom gate, the view test and the budget, as
  // `chipCandidates` guarantees it a chip at any zoom; only the de-dup still applies.
  const selected = selectedName == null ? [] : free.filter((p) => p.name === selectedName);
  if (zoom < STOOD_PLACE_LABEL_MIN_ZOOM) return selected;
  const rest = free.filter((p) => (selectedName == null || p.name !== selectedName)
    && (!bounds || bounds.contains([p.lat, p.lng])));
  const covered = warnNames ? rest.filter((p) => warnNames.has(p.name)) : [];
  const budgeted = (warnNames ? rest.filter((p) => !warnNames.has(p.name)) : rest)
    .slice(0, Math.max(0, budgetLeft));
  return [...selected, ...covered, ...budgeted];
}

// ── The placement pass ───────────────────────────────────────────────────────────────────────────

/**
 * The one greedy pass, in priority order (README §6). Every {@code item} must already carry a
 * measured {@code {w, h}} alongside its anchor {@code {x, y}} — see the module doc comment for why
 * measurement stays the DOM host's job. Uses the Map tab's own ladder ({@link MAP_NUDGES} ×
 * {@link mapDxOffsets}), never the Plan callers' — see {@code labelPlacement.js} for why the two
 * stay independent.
 *
 * @param {Array<{key: string, x: number, y: number, w: number, h: number}>} items in PRIORITY
 *        ORDER — an earlier item that fits keeps its space regardless of what a later one would
 *        have preferred
 * @param {number} frameWidth
 * @param {number} frameHeight
 * @param {Array<{x: number, y: number, w: number, h: number}>} [obstacles] pre-seeded boxes (the
 *        live chrome rects, {@code utils/labelPlacement.js}'s {@code seedObstacles}) — never
 *        mutated
 * @param {object} [options]
 * @param {number[]} [options.dy] the vertical ladder to walk; defaults to {@link MAP_NUDGES}. {@code dx} is always
 *        {@link mapDxOffsets} unless {@code options.dx} says otherwise (badges alone pass a ladder and no dx)
 * @param {Function} [options.dx] {@code (w) => number[]}; defaults to {@link mapDxOffsets}
 * @returns {Map<string, {x: number, y: number, w: number, h: number}>} placed boxes, keyed by each
 *          item's own {@code key}. An item with no entry here was dropped — never stacked, never
 *          shrunk (README: "an unreadable name is worse than a missing one").
 */
export function placeLabelPass(items, frameWidth, frameHeight, obstacles = [], options = {}) {
  const { dy = MAP_NUDGES, dx = mapDxOffsets } = options;
  // P4c (performance review F18): one copy per pass, pushed into, instead of a spread per placement.
  // The caller's `obstacles` is reused after the pass (MapLabels' compact-dot fallback) and never mutated.
  const boxes = [...obstacles];
  const placed = new Map();
  for (const item of items) {
    const box = placeWithNudges(
      { x: item.x, y: item.y },
      { w: item.w, h: item.h },
      boxes,
      frameWidth,
      frameHeight,
      { dy, dx },
    );
    if (box) {
      boxes.push(box);
      placed.set(item.key, box);
    }
  }
  return placed;
}

// ── The rated badge's overhang (outcome-rating-plan.md §1 #4, §2 #6, O4b) ─────────────────────────

/**
 * How far the "you rated this" badge hangs outside a chip's own box: 9px to the right and 7px up
 * ({@code .wf-rated-badge}'s {@code right: -9px; top: -7px}). The chip is measured by
 * {@code offsetWidth/offsetHeight}, which an absolutely positioned child does not enlarge, so
 * without folding this in the placer sees the chip and not the badge and would put a neighbour
 * under it at any density.
 */
export const BADGE_OVERHANG_X = 9;
export const BADGE_OVERHANG_Y = 7;

/**
 * Whether a chip or pin draws the rated badge: the spot carries the reader's own record
 * ({@code spot.myRating}, set only on a PAST window) and is not one of Ask's picks — a pick is built
 * from the PICK'S own window, which need not be the one on screen, so it speaks for none of the
 * reader's records here.
 *
 * @param {{myRating: ?(number|string), askPick: ?object}} spot
 * @returns {boolean}
 */
export function hasRatedBadge(spot) {
  return spot.myRating != null && !spot.askPick;
}

/**
 * The placer item for a chip that wears the rated badge: its measured box grown to include the
 * overhang (right and up), the anchor shifted by half of it so the CHIP itself keeps exactly the
 * place it would have had without a badge ({@link placeLabelPass} centres a box on its anchor).
 * Pair with {@link chipBoxWithinBadgedBox} once placed.
 *
 * @param {{key: string, x: number, y: number, w: number, h: number}} item a measured chip item
 * @returns {{key: string, x: number, y: number, w: number, h: number}}
 */
export function withBadgeOverhang(item) {
  return {
    ...item,
    x: item.x + BADGE_OVERHANG_X / 2,
    y: item.y - BADGE_OVERHANG_Y / 2,
    w: item.w + BADGE_OVERHANG_X,
    h: item.h + BADGE_OVERHANG_Y,
  };
}

/**
 * The chip's own box inside a box {@link placeLabelPass} placed for {@link withBadgeOverhang}: the
 * reserved box's left edge and bottom, minus the overhang above and to the right. This is where the
 * chip is DRAWN; the reserved box stays in the placer's committed list so later items keep clear of
 * the badge.
 *
 * @param {{x: number, y: number, w: number, h: number}} box a placed, badge-inclusive box
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function chipBoxWithinBadgedBox(box) {
  return {
    x: box.x,
    y: box.y + BADGE_OVERHANG_Y,
    w: box.w - BADGE_OVERHANG_X,
    h: box.h - BADGE_OVERHANG_Y,
  };
}
