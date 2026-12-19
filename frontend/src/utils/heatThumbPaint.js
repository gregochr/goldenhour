import { centroid, drawGeo } from './heatField.js';
import { POINT_SCORE_INDEX, splitByReach } from './heatSpots.js';
import { stoodFieldPointsFor } from './mapStandDown.js';
import { daysOut, fieldBloomAllowed, fieldConfidence, resolveConfidence } from './confidenceUtils.js';
import { placeWithNudges } from './labelPlacement.js';
import { isFoldedQuiet } from './quietDays.js';
import { TINY_NAME_WIDTH } from './heatAreaLabel.js';

/**
 * The heat strip's thumbnail painting, as pure helpers (the heat strip's {@code useHeatThumbFrames}
 * hook calls them): which places each card hands the kernel, the options object {@code drawGeo}
 * takes, where the home marker and region labels anchor, and the greedy label placement.
 */

/** Grid step, radius floor, radius factor and blur — the prototype's thumbnail dials (plan §4.3). */
const THUMB_GRID = 4;
const THUMB_RADIUS_MIN = 10;
const THUMB_RADIUS_FACTOR = 0.155;
const THUMB_BLUR = 2.4;
const THUMB_LINE = 0.5;

/**
 * The bloom dials for this surface — `docs/design/map-tab-v2/README.md`, "The heat bloom
 * (required on a dark ground)" table's "Plan tab thumbnails" row (155/0.9). `bloomFrom` must stay
 * at 3.0 on every surface (the gate where the warm stops begin — see
 * `field()`'s comment in `heatField.js`); to tame this small surface's glow, `bloomBlur` is cut to
 * 0.9 — never raise the gate.
 */
const THUMB_BLOOM = 1;
const THUMB_BLOOM_FROM = 3;
const THUMB_BLOOM_A = 155;
const THUMB_BLOOM_BLUR = 0.9;

/** The dashed outline's width on a thumbnail, in CSS px (handoff task 6: 1px where the Map's is heavier). */
const THUMB_OUTLINE_WIDTH = 1;

/**
 * Splits one card's three place lists by the drive tier (the reach-field plan): each already-guarded
 * list is split, the within halves going where today's lists go and the beyond halves into one faded
 * {@code beyond} option. Tier Any, unmeasured, nothing beyond, or an away card: every half is the input.
 *
 * @param {object} card the window card
 * @param {object} lists {@code pointSets}, {@code stoodSets}, {@code fieldReachById}, and the card's
 *   {@code hatched} flag and {@code unrated} list
 * @returns {{hatched: boolean, pointSplit: object, unratedSplit: object, stoodSplit: object,
 *   points: Array, beyondStoodField: ?Array, hasBeyond: boolean}} the splits
 */
export function splitCardPlaces(card, {
  pointSets, stoodSets, fieldReachById, hatched, unrated,
}) {
  // The point sets are KEYED, never positional (heatSpots.js): the integer the kernel takes
  // does not exist at this call site, and every point carries its one score at
  // POINT_SCORE_INDEX.
  const allPoints = pointSets?.get?.(card.key) || [];
  const splitOf = (list) => (card.away || !list
    ? { within: list, beyond: [] }
    : splitByReach(list, fieldReachById, card.reachLimitMinutes, card.reachMeasured));
  const unratedList = card.away || hatched || !unrated?.length ? null : unrated;
  const stoodList = card.away || !stoodSets?.get?.(card.key)?.length
    ? null : stoodSets.get(card.key);
  const pointSplit = splitOf(allPoints);
  const unratedSplit = splitOf(unratedList);
  const stoodSplit = splitOf(stoodList);
  return {
    hatched,
    pointSplit,
    unratedSplit,
    stoodSplit,
    points: pointSplit.within,
    beyondStoodField: stoodSplit.beyond.length ? stoodFieldPointsFor(stoodSplit.beyond) : null,
    hasBeyond: [pointSplit, unratedSplit, stoodSplit].some((split) => split.beyond.length > 0),
  };
}

/**
 * The per-place layers inside the reach: "not rated yet" ground, stood-down ground, and the stood field.
 * Each key is spread only when its list is non-empty.
 *
 * @param {{unratedSplit: object, stoodSplit: object}} splits the card's splits
 * @returns {object} the keys to spread into the options
 */
export function withinLayers({ unratedSplit, stoodSplit }) {
  return {
    // "Not rated yet" ground (thin-sample plan F2): not under a whole-plate hatch (it is
    // already hatched — the same predicate, not an empty set), nor on an away cell.
    // A shaped, unscored window (S5b-1) has no evidence to hatch from (`unratedSets` needs a rated or stood place),
    // so it hatches around the reader's own unrated places alone, from the grounds below.
    ...(unratedSplit.within?.length ? { unrated: unratedSplit.within } : null),
    // Stood-down ground (big-seas plan F4): the Map's list, never on an away cell. Unlike the
    // unrated layer it is NOT withheld on an unscored window: a window where every place stood
    // down has no rating, and is the one this exists for. Disc radius = the field's `radius`.
    ...(stoodSplit.within?.length ? { stood: stoodSplit.within } : null),
    // The same list, same guards, blended into the colour at 1 star (draw time only; stood-down-field
    // plan D2): the field then agrees with the hatch and the count instead of reading the rated few alone.
    ...(stoodSplit.within?.length ? { stoodField: stoodFieldPointsFor(stoodSplit.within) } : null),
  };
}

/**
 * The places beyond the drive tier, painted faded under the within layer (heatField {@code beyond}).
 * Spread only when something is beyond, so tier Any / no postcode / all within add no key.
 *
 * @param {object} splits the card's splits
 * @returns {?object} the keys to spread into the options, or null
 */
export function beyondLayer({
  pointSplit, unratedSplit, stoodSplit, beyondStoodField, hasBeyond,
}) {
  if (!hasBeyond) return null;
  return {
    beyond: {
      points: pointSplit.beyond,
      ...(unratedSplit.beyond.length ? { unrated: unratedSplit.beyond } : null),
      ...(stoodSplit.beyond.length ? { stood: stoodSplit.beyond, stoodField: beyondStoodField } : null),
    },
  };
}

/**
 * Outside the reader's sub-regions (S5b-1, handoff task 6): the veil under the field and a 1px dashed outline
 * after it, from the window's own two grounds. Spread only on a shaped body that holds place states for this
 * window. Zero picks: {@code allowed} is empty, so the veil covers all the land and no outline is drawn.
 *
 * @param {object} card the window card
 * @param {boolean} shaped whether the body is shaped by the reader's picks
 * @param {?Map} groundSets the per-window grounds
 * @returns {?object} the keys to spread into the options, or null
 */
export function outsideLayer(card, shaped, groundSets) {
  if (!(shaped && !card.away && groundSets?.get?.(card.key))) return null;
  return {
    outside: groundSets.get(card.key).outside,
    allowed: groundSets.get(card.key).allowed,
    outlineWidth: THUMB_OUTLINE_WIDTH,
  };
}

/**
 * The ember bloom (Fell F3a, D3; light's palette carries a subtractive ink bloom instead, F4b review P1). Withheld for a window with no
 * rating ({@code fieldBloomAllowed}) and wherever the theme's palette has no bloom colour, where this returns null so
 * {@code drawGeo} sees today's exact options object.
 *
 * @param {object} card the window card
 * @param {{bloom: ?number[]}} palette the theme's palette (`paletteFor(theme)`)
 * @returns {?object} the bloom dials, or null
 */
export function bloomLayer(card, palette) {
  if (!fieldBloomAllowed(card.verdict) || !palette.bloom) return null;
  return {
    bloom: THUMB_BLOOM,
    bloomRGB: palette.bloom,
    // Spread only where it differs from the kernel's own default (additive), so dark's options object is exactly today's.
    ...(palette.bloomComposite && palette.bloomComposite !== 'lighter' ? { bloomComposite: palette.bloomComposite } : null),
    bloomFrom: THUMB_BLOOM_FROM,
    bloomA: palette.bloomA ?? THUMB_BLOOM_A,
    bloomBlur: THUMB_BLOOM_BLUR,
  };
}

/**
 * The options object one card's {@code drawGeo} call takes.
 *
 * @param {object} card the window card
 * @param {object} args {@code cardWidth}, the card's {@code splits}, {@code todayStr}, {@code fitTo},
 *   {@code shaped}, {@code groundSets}, and the theme's {@code palette} (`paletteFor(theme)`) and {@code ramp}
 *   (`rampFor(theme)`)
 * @returns {object} the kernel options
 */
export function thumbDrawOptions(card, {
  cardWidth, splits, todayStr, fitTo, shaped, groundSets, palette, ramp,
}) {
  const tier = resolveConfidence(
    { confidence: card.confidence }, daysOut(card.date, todayStr),
  );
  return {
    palette,
    ramp: ramp.rgb,
    // The sky ratings' thumbnails take the field's local peak (the aurora thumbnail builds its own options and does not).
    localPeak: true,
    // The theme's peak field alpha, as the map's field takes it (null for dark: the kernel's own 206).
    ...(palette.fieldAlpha != null ? { alpha: palette.fieldAlpha } : null),
    grid: THUMB_GRID,
    // Scaled to THIS card, so each card is drawn with a blur radius matching its own measured
    // width rather than a neighbour's — the same reason widths are measured per card.
    radius: Math.max(THUMB_RADIUS_MIN, cardWidth * THUMB_RADIUS_FACTOR),
    blur: THUMB_BLUR,
    line: THUMB_LINE,
    // One scalar for the haze and the badge decay, so the picture cannot look more certain
    // than the word beside it (plan D3).
    // An UNRATED ("too few rated") window is capped at the low tier's haze (stood-down-field plan D3).
    conf: fieldConfidence(tier, card.verdict),
    // Off the same Set the markup reads, rather than off `points.length` here: one predicate,
    // so a hatched plate and an unmarked cell can never describe the same window.
    // ...except where the window stood places down: the plate's "not rated yet" would then lie
    // over ground that was looked at, so the plate hatch is withdrawn and the per-place layers
    // (stood, and any still-unrated places) say it instead (big-seas F4, Map parity).
    hatch: splits.hatched,
    ...withinLayers(splits),
    ...beyondLayer(splits),
    fit: fitTo,
    ...outsideLayer(card, shaped, groundSets),
    ...bloomLayer(card, palette),
  };
}

/**
 * Paints one card's canvas and returns the projection, or null when {@code drawGeo} declines (geo failed, or too
 * small). No projection, no anchors — three different reasons (P0's note on {@code drawGeo}), none of which
 * leaves geometry worth keeping.
 *
 * @param {object} card the window card
 * @param {HTMLCanvasElement} canvas the card's canvas
 * @param {object} args {@code cardWidth}, {@code cardHeight}, {@code splits}, and the options inputs
 * @returns {?Function} the projection, or null
 */
export function drawThumb(card, canvas, {
  cardWidth, cardHeight, splits, todayStr, fitTo, shaped, groundSets, palette, ramp,
}) {
  return drawGeo(canvas, cardWidth, cardHeight, splits.points, POINT_SCORE_INDEX, thumbDrawOptions(card, {
    cardWidth, splits, todayStr, fitTo, shaped, groundSets, palette, ramp,
  }));
}

/**
 * Home is drawn from the SAME framing spots the region anchors read, never a card's own point set — the
 * region's location on the coastline does not change from window to window, only which projection is drawing it
 * (field-geography plan §2.5). Null under an away origin, with no postcode, or off the projection.
 *
 * @param {Function} projection the card's projection
 * @param {?object} origin the away origin, or null at home
 * @param {?{lat: number, lon: number}} homeCoords the reader's home
 * @returns {?Array<number>} {@code [x, y]} or null
 */
export function homeAnchor(projection, origin, homeCoords) {
  if (origin || !homeCoords) return null;
  const at = projection([homeCoords.lon, homeCoords.lat]);
  return at && Number.isFinite(at[0]) && Number.isFinite(at[1]) ? at : null;
}

/**
 * The region name anchors, in scope order, skipping any that project off the plate.
 *
 * @param {Function} projection the card's projection
 * @param {Array} framed the framing spots
 * @param {Array<string>} scopeNames the scope region names
 * @returns {Array<{name: string, x: number, y: number}>} the anchors
 */
export function regionAnchors(projection, framed, scopeNames) {
  const regions = [];
  for (const name of scopeNames) {
    const at = centroid(framed, name, (s) => projection([s.lng, s.lat]));
    if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue;
    regions.push({ name, x: at[0], y: at[1] });
  }
  return regions;
}

/**
 * One card's frame: the geometry the thumbnail overlay's labels anchor to.
 *
 * @param {object} card the window card
 * @param {object} args {@code cardWidth}, {@code cardHeight}, {@code projection}, {@code origin},
 *   {@code homeCoords}, {@code framed}, {@code scopeNames}
 * @returns {object} the frame
 */
export function buildFrame(card, {
  cardWidth, cardHeight, projection, origin, homeCoords, framed, scopeNames,
}) {
  return {
    width: cardWidth,
    height: cardHeight,
    home: homeAnchor(projection, origin, homeCoords),
    regions: regionAnchors(projection, framed, scopeNames),
    tiny: cardWidth < TINY_NAME_WIDTH,
    hot: card.hotRegionName ?? null,
  };
}

/**
 * The measured size of a candidate label node, zero when it has not been laid out.
 *
 * @param {?{offsetWidth: number, offsetHeight: number}} node the DOM node, or undefined
 * @returns {{w: number, h: number}} the size
 */
function nodeSize(node) {
  return { w: node?.offsetWidth ?? 0, h: node?.offsetHeight ?? 0 };
}

/**
 * The greedy placement pass for one frame — home first, then regions in scope order (field-geography plan
 * §2.5), each through G1's {@code placeWithNudges} against the accumulating box list.
 *
 * @param {string} cardKey the card's key
 * @param {object} f the card's frame
 * @param {Map} nodes the registered label nodes
 * @returns {{frame: object, home: ?object, regions: Map}} the placement
 */
export function placeFrameLabels(cardKey, f, nodes) {
  const boxes = [];
  let home = null;
  if (f.home) {
    const { w, h } = nodeSize(nodes.get(`${cardKey}::home`));
    if (w > 0 && h > 0) {
      const box = placeWithNudges({ x: f.home[0], y: f.home[1] }, { w, h }, boxes, f.width, f.height);
      if (box) {
        boxes.push(box);
        home = box;
      }
    }
  }
  const regions = new Map();
  for (const region of f.regions) {
    const { w, h } = nodeSize(nodes.get(`${cardKey}::region::${region.name}`));
    // A zero-measured candidate means the browser has laid nothing out yet (the ordinary state
    // in jsdom) — placing on it would pin every region to one point.
    if (!(w > 0) || !(h > 0)) continue;
    const box = placeWithNudges({ x: region.x, y: region.y }, { w, h }, boxes, f.width, f.height);
    if (box) {
      boxes.push(box);
      regions.set(region.name, box);
    }
  }
  return { frame: f, home, regions };
}

/**
 * Every frame's placement, keyed by card key.
 *
 * @param {Map} frames card key to frame
 * @param {Map} nodes the registered label nodes
 * @returns {Map} card key to placement
 */
export function placeAllLabels(frames, nodes) {
  const next = new Map();
  for (const [cardKey, f] of frames) next.set(cardKey, placeFrameLabels(cardKey, f, nodes));
  return next;
}

/**
 * The key of the card whose well the canvas hook's gate measures: the first PLACED card of the matrix, never
 * an away card (it mounts no canvas) and never one inside a folded quiet day (its well measures 0).
 *
 * @param {{days: Array}} matrix the window matrix
 * @param {*} quietDates the quiet dates
 * @param {*} quietOpen the opened quiet days
 * @returns {?string} the key, or null
 */
export function firstPlacedKey(matrix, quietDates, quietOpen) {
  for (const day of matrix.days) {
    if (isFoldedQuiet(day.date, quietDates, quietOpen)) continue;
    if (day.am && !day.am.away) return day.am.key;
    if (day.pm && !day.pm.away) return day.pm.key;
  }
  return null;
}
