/**
 * The Map tab's label layer, pure computation (code-quality-plan.md §3 and §4.1): everything
 * `components/map/MapLabels.jsx` derives from its props and from a measured frame, with no React and no
 * Leaflet. A caller projects points and reads bounds itself and hands this module plain functions and
 * values, which is what lets each step be proven on its own.
 *
 * <p>Three groups: the frame a paint builds (`buildLabelFrame`), the DOM order and box styles the render
 * reads, and the words and attributes of each label kind (chip, pick, region, stood place, tooltip).
 */

import { RING_MIN_PX, RING_TIERS } from './reachRings.js';
import { compareText } from './compareText.js';
import { ratingFace } from './ratingFace.js';
import {
  chipBudget, chipCandidates, fallbackChipSpots, hasRatedBadge, homeLabelItems, regionLabelItems,
  ringLabelItems, selectedBigSeasFirst, standDownRegionItems, stoodPlaceCandidates, verdictWord,
  withoutBigSeasDuplicates, withStandDownLabels, NO_BIG_SEAS_CHIPS, REGION_TINY_FRAME_WIDTH,
} from './mapLabels.js';
import { heatSpotKey } from './heatSpots.js';
import { formatDriveDuration } from './briefingDisplay.js';
import { badgeAccessibleClause } from './outcomeRatingJoin.js';
import { tideAccessibleClause, tideTierHeading } from './mapTideFit.js';
import { stoodPlaceCauseWord } from './standDown.js';
import { VERDICT_WORDS } from './verdictWords.js';
import { isMultiRank, ranksOf } from './askPickChip.js';
import { NOT_IN_WARNING_WORDS, regionHasSevereWarning } from './warningLens.js';

/** No stood-down region labels: one stable identity, so the default never repaints the pass. */
const NO_STAND_REGIONS = [];

/** No stood-down places: one stable identity, so the default never repaints the pass. */
const NO_STOOD_PLACES = Object.freeze([]);
const NO_MARK_ONLY_SPOTS = Object.freeze([]);

/**
 * What a place the server marked {@code gated} is called on its chip and in its tooltip (sub-regions S5a).
 * Always these words and never "not rated" or "unrated": it is not a gap in the forecast, it is not this
 * reader's.
 */
export const OUTSIDE_PICKS_WORDS = 'outside your sub-regions';

/**
 * A ring wider than this multiple of the frame's larger side is entirely off-frame — skip its
 * label along with its circle. {@code MapHeatLayer}'s own constant of the same name and value; not exported from
 * `utils/reachRings.js` because it is a per-host DISPLAY concern, not a fact about the tiers.
 */
const RING_OFFFRAME_FACTOR = 1.15;

/**
 * The side of a pick's BARE rank circle, in px — the 17px circle plus the 4px of plate around it
 * (`.wf-maplab-pick[data-compact]`). Known rather than measured: the fallback is placed in the same
 * layout effect that measured the full chip, from a node that is still showing its full width.
 */
export const PICK_DOT_PX = 25;

/**
 * The label layer's props with their defaults applied. A default fills a prop that is {@code undefined} and
 * nothing else: {@code null} stays {@code null}, exactly as a default parameter would treat it.
 *
 * @param {object} props the props `MapLabels` was given
 * @returns {object} the props, every optional one filled
 */
export function labelProps(props) {
  const defaults = {
    standRegions: NO_STAND_REGIONS,
    homeCoords: null,
    rings: false,
    reachMeasured: false,
    selectedName: null,
    onSelect: null,
    onSelectAskPick: null,
    eventLabel: '',
    bottomInset: 0,
    chromeKey: '',
    omitUnrated: false,
    bigSeasChips: NO_BIG_SEAS_CHIPS,
    regionPicks: null,
    stoodPlaces: NO_STOOD_PLACES,
    markOnlySpots: NO_MARK_ONLY_SPOTS,
    warnCovered: null,
    warnRegions: null,
    plannedNames: null,
  };
  const filled = { ...props };
  for (const [key, value] of Object.entries(defaults)) {
    if (filled[key] === undefined) filled[key] = value;
  }
  return filled;
}

/**
 * A key that changes when the reader's bookmarks do: the bookmark mark widens a chip, so bookmarking or
 * un-bookmarking a place must produce a new frame to re-measure and re-place. Empty until they have loaded.
 *
 * @param {{status: string, placeIds: Iterable<number>}} favourites the favourites context value
 * @returns {string} the sorted ids, comma-joined
 */
export function favouritesStarKey(favourites) {
  return favourites.status === 'ready' ? [...favourites.placeIds].sort((a, b) => a - b).join(',') : '';
}

/** The planned names as a repaint key: the Set is new on every render, its content is not. */
export function plannedNamesKey(plannedNames) {
  return plannedNames ? [...plannedNames].sort(compareText).join('|') : '';
}

/**
 * The chrome wrapper the hover tooltips portal into: the Leaflet container's parent, the SAME node `MapView`
 * renders the container and the chrome siblings into.
 *
 * @param {?object} map the Leaflet map
 * @returns {?Element} the wrapper, or null
 */
export function chromeRootOf(map) {
  return map?.getContainer?.()?.parentElement ?? null;
}

/**
 * Aurora only (aurora-heat-plan.md §4 #8): an unrated spot is not drawn. The aurora 1-star fill
 * (#3A4670, was #384262) is about 1.1:1 against the no-data grey, so a poor night and no data would be the same
 * pixels. A pick is always kept, and so is a place a selected hot topic marks.
 *
 * @param {Array<object>} allSpots the pool
 * @param {boolean} omitUnrated whether unrated spots are dropped
 * @returns {Array<object>} the pool itself when nothing is dropped, otherwise the kept spots
 */
export function visibleSpots(allSpots, omitUnrated) {
  return omitUnrated
    ? allSpots.filter((spot) => Number.isFinite(spot.rating) || spot.askPick || spot.topicMarks)
    : allSpots;
}

/**
 * The order the chips are put in the DOM — which is the order a keyboard reader Tabs through them. Ask
 * PhotoCast's picks come first and in RANK order; every other chip follows as offered, after the big-seas
 * chips (F2).
 *
 * @param {Array<{spot: object}>} chips `frame.chips`, in placement order
 * @param {Array<object>} [seas] the big-seas items
 * @returns {Array<object>} the same entries, in DOM order
 */
export function inDomOrder(chips, seas = []) {
  const picks = chips.filter(({ spot }) => spot.askPick)
    .sort((a, b) => a.spot.askPick.rank - b.spot.askPick.rank);
  return [
    ...picks,
    ...seas.map((item) => ({ seas: item })),
    ...chips.filter(({ spot }) => !spot.askPick),
  ];
}

/**
 * A pick's bare rank circle put on its own point whether or not the air there is clear. Clamped into the
 * frame; null when the point itself is outside it.
 *
 * @param {number} x the pick's projected x, in frame px
 * @param {number} y the pick's projected y, in frame px
 * @param {number} frameWidth the frame width
 * @param {number} frameHeight the frame height
 * @returns {?{x: number, y: number, w: number, h: number}} a top-left box, or null
 */
export function forcedDot(x, y, frameWidth, frameHeight) {
  return forcedBox(x, y, { w: PICK_DOT_PX, h: PICK_DOT_PX }, frameWidth, frameHeight);
}

/**
 * A box of a known size put on its own centre point whether or not the air there is clear. Clamped into the
 * frame; null when the point itself is outside it.
 *
 * @param {number} x the centre's projected x, in frame px
 * @param {number} y the centre's projected y, in frame px
 * @param {{w: number, h: number}} size the box size
 * @param {number} frameWidth the frame width
 * @param {number} frameHeight the frame height
 * @returns {?{x: number, y: number, w: number, h: number}} a top-left box, or null
 */
export function forcedBox(x, y, size, frameWidth, frameHeight) {
  const { w, h } = size;
  if (!(x > 0 && x < frameWidth && y > 0 && y < frameHeight)) return null;
  const clampTo = (v, max, size) => Math.min(Math.max(v, 1), max - 1 - size);
  return {
    x: clampTo(x - w / 2, frameWidth, w),
    y: clampTo(y - h / 2, frameHeight, h),
    w,
    h,
  };
}

/** A badge drawn alone is 22px across (`.wf-topic-alone`), and the badges of one place sit 2px apart. */
export const TOPIC_BADGE_ALONE_PX = 22;
const TOPIC_BADGE_GAP_PX = 2;

/**
 * The badges-alone ladder: vertical nudges only (no dx), so a symbol stays on its own meridian and never drifts
 * toward a neighbour's place.
 */
export const TOPIC_ALONE_NUDGES = [0, -14, 14, -24, 24];

/**
 * The size of one place's badges alone: known rather than measured, as {@link PICK_DOT_PX} is.
 *
 * @param {number} count how many badges the place carries
 * @returns {{w: number, h: number}} the group's box
 */
export function topicAloneSize(count) {
  return {
    w: count * TOPIC_BADGE_ALONE_PX + Math.max(0, count - 1) * TOPIC_BADGE_GAP_PX,
    h: TOPIC_BADGE_ALONE_PX,
  };
}

/**
 * The topic names of a place's marks, comma-joined: the words a chip's name, an alone badge's name and its title say.
 *
 * @param {?Array<{name: string}>} marks the place's marks
 * @returns {string} the names, empty for no marks
 */
export function topicNamesOf(marks) {
  return (marks ?? []).map((mark) => mark.name).join(', ');
}

/**
 * The reach rings with a pixel radius, minus the two the field skips drawing: illegibly small (the shared
 * `RING_MIN_PX` floor) or entirely off-frame. A ring the canvas skips must not still carry a label.
 *
 * @param {boolean} ringsActive whether rings are on and home is known
 * @param {number} width the frame width
 * @param {number} height the frame height
 * @param {Function} pxPerKm reads the pixels per km at home (called once per tier)
 * @returns {Array<object>} the drawn tiers, each with {@code r}
 */
export function ringRadii(ringsActive, width, height, pxPerKm) {
  if (!ringsActive) return [];
  return RING_TIERS
    .map((ring) => ({ ...ring, r: ring.km * pxPerKm() }))
    .filter((ring) => ring.r >= RING_MIN_PX && ring.r <= Math.max(width, height) * RING_OFFFRAME_FACTOR);
}

/**
 * The names of the spots inside the viewport: of the de-duplicated pool, and of the whole pool.
 *
 * @param {?Function} getBounds reads the viewport bounds, or null when the map cannot say
 * @param {Array<object>} pool the pool minus places a big-seas chip stands for
 * @param {Array<object>} spots the whole pool
 * @returns {{inViewNames: ?Set<string>, inViewAll: ?Set<string>}} both null without bounds
 */
export function inViewNameSets(getBounds, pool, spots) {
  if (!getBounds) return { inViewNames: null, inViewAll: null };
  const bounds = getBounds();
  const named = (list) => new Set(list.filter((s) => bounds.contains([s.lat, s.lng])).map((s) => s.name));
  return { inViewNames: named(pool), inViewAll: named(spots) };
}

/**
 * The marked spots inside the viewport, projected: the places that must show a symbol whether or not their chip
 * fits.
 *
 * @param {Array<object>} spots the whole pool
 * @param {?Set<string>} inViewAll the names inside the viewport, or null when the map cannot say (all are)
 * @param {Function} project item to {@code [x, y]}
 * @returns {Array<{spot: object, x: number, y: number}>} the marked places
 */
function markedInView(spots, inViewAll, project) {
  return spots
    .filter((s) => s.topicMarks && (!inViewAll || inViewAll.has(s.name)))
    .map((spot) => {
      const [x, y] = project(spot);
      return { spot, x, y };
    });
}

/**
 * A chip's accessible name with the names of the topics marking its place after the existing clauses.
 *
 * @param {string} label the name so far
 * @param {?Array<{name: string}>} marks the place's marks
 * @returns {string} the name, unchanged when the place is unmarked
 */
function withTopicNames(label, marks) {
  return marks ? `${label}, ${topicNamesOf(marks)}` : label;
}

/**
 * Each item with its projected point: {@code {[field]: item, x, y}}.
 *
 * @param {Array<object>} items the candidates
 * @param {Function} project item to {@code [x, y]}
 * @param {string} field the key the item is stored under
 * @returns {Array<object>} the projected entries
 */
function projected(items, project, field) {
  return items.map((item) => {
    const [x, y] = project(item);
    return { [field]: item, x, y };
  });
}

/**
 * The ordinary chips and the fallback chips of a big-seas day, both projected.
 *
 * @param {object} args the pool, the in-view sets, the zoom, the selection and the big-seas chips
 * @returns {{chips: Array<object>, fallbackChips: Array<object>}} projected candidates
 */
function chipLists(args) {
  const {
    pool, spots, inViewNames, inViewAll, zoom, selectedName, bigSeasChips, project,
  } = args;
  const chips = projected(chipCandidates({
    spots: pool, inViewNames, zoom, selectedName,
  }), project, 'spot');
  const fallbackChips = projected(fallbackChipSpots({
    spots,
    suppressedNames: new Set(bigSeasChips.map((it) => it.name)),
    inViewNames: inViewAll,
    zoom,
    selectedName,
  }), project, 'spot');
  return { chips, fallbackChips };
}

/**
 * The stood-down places this paint names (stood-down-place-labels-plan.md §3): the in-view pool (minus
 * marked places) sliced to the budget is what counts; places outside the slice do not spend it.
 *
 * @param {object} args the lists and view state the stood places are chosen against
 * @returns {Array<{place: object, x: number, y: number}>} projected stood places
 */
function stoodList(args) {
  const {
    pool, inViewNames, chips, fallbackChips, bigSeasChips, zoom, getBounds, stoodPlaces, selectedName, warnCovered,
    project,
  } = args;
  const inViewPool = inViewNames ? pool.filter((s) => inViewNames.has(s.name)) : pool;
  const budgetedChipCount = Math.min(inViewPool.filter((s) => !s.topicMarks && !s.warnIn).length, chipBudget(zoom));
  const takenKeys = new Set([
    ...chips.map(({ spot }) => heatSpotKey(spot)),
    ...fallbackChips.map(({ spot }) => heatSpotKey(spot)),
    ...bigSeasChips.map((it) => `#${it.locationId}`),
  ]);
  return projected(stoodPlaceCandidates({
    stoodPlaces,
    zoom,
    bounds: getBounds ? getBounds() : null,
    takenKeys,
    budgetLeft: Math.max(0, chipBudget(zoom) - budgetedChipCount),
    selectedName,
    warnNames: warnCovered,
  }), project, 'place');
}

/**
 * The frame one paint commits: every candidate list, projected, with the frame size. Pure data, no DOM
 * measurement yet; the placement pass measures and places it.
 *
 * @param {object} input the size, zoom, the pool and what the layer was given (see the fields read below);
 *   {@code toPoint} maps {@code [lat, lng]} to a container point, {@code getBounds} reads the viewport (null
 *   when the map cannot), {@code pxPerKm} reads the pixels per km at home
 * @returns {object} the frame
 */
export function buildLabelFrame(input) {
  const {
    width, height, zoom, spots, selectedName, bigSeasChips, standRegions, homeCoords, rings, reachMeasured,
    toPoint, getBounds, pxPerKm, stoodPlaces, warnCovered, markOnlySpots = NO_MARK_ONLY_SPOTS,
  } = input;
  const project = (spot) => {
    const p = toPoint([spot.lat, spot.lng]);
    return [p.x, p.y];
  };
  const home = (homeCoords?.lat != null && homeCoords?.lon != null)
    ? toPoint([homeCoords.lat, homeCoords.lon])
    : null;
  const ringsActive = Boolean(home) && rings;
  const ringsWithRadius = ringRadii(ringsActive, width, height, pxPerKm);
  const pool = withoutBigSeasDuplicates(spots, bigSeasChips);
  const markedAll = markOnlySpots.length > 0 ? [...spots, ...markOnlySpots] : spots;
  const marksByName = new Map(markedAll.filter((s) => s.topicMarks).map((s) => [s.name, s.topicMarks]));
  const { inViewNames, inViewAll } = inViewNameSets(getBounds, pool, markedAll);
  const { chips, fallbackChips } = chipLists({
    pool, spots, inViewNames, inViewAll, zoom, selectedName, bigSeasChips, project,
  });
  const stood = stoodList({
    pool, inViewNames, chips, fallbackChips, bigSeasChips, zoom, getBounds, stoodPlaces, selectedName, warnCovered,
    project,
  });
  return {
    width,
    height,
    home,
    // A qualified stood-down region's label replaces its ordinary one (big-seas plan F3). Not the places a
    // topic mark APPENDED: a region's label and its hottest-region pick read the pool the reader's filters left.
    regionItems: withStandDownLabels(
      regionLabelItems(spots.filter((s) => !s.topicMarkAdded), project, zoom),
      standDownRegionItems(standRegions, project, zoom),
    ),
    ringItems: ringsActive ? ringLabelItems({
      homePoint: home, zoom, ringsWithRadius, frameHeight: height, reachMeasured, formatDuration: formatDriveDuration,
    }) : [],
    homeItems: home ? homeLabelItems(home, zoom) : [],
    chips,
    fallbackChips,
    stood,
    // The marked places in view, chip or not: the placement pass decides which of them get badges alone.
    marked: markedInView(markedAll, inViewAll, project),
    bigSeasItems: selectedBigSeasFirst(bigSeasChips, selectedName).map((it) => {
      const [x, y] = project(it);
      return { ...it, x, y, topicMarks: marksByName.get(it.name) };
    }),
    tiny: width < REGION_TINY_FRAME_WIDTH,
  };
}

/**
 * The inline position of a label: placed at its box, hidden once measured with no box, parked off-screen
 * while it is still being measured.
 *
 * @param {?{x: number, y: number}} box the placed box, or a falsy value
 * @param {boolean} isMeasured whether the pass has run for this frame
 * @returns {object} the style
 */
export function labelBoxStyle(box, isMeasured) {
  if (isMeasured && !box) return { display: 'none' };
  if (!box) return { left: '-9999px', top: '0px', visibility: 'hidden' };
  return { left: `${box.x}px`, top: `${box.y}px` };
}

/**
 * {@link labelBoxStyle} for a label that is a button, so can hold focus while it is moved in the DOM. A place chip,
 * big-seas chip or stood-down label goes first while selected, so closing its callout moves the one that has focus;
 * badges alone follow the pool's order, which the caller can change. It parks off-screen without
 * {@code visibility: hidden}: React puts focus back on a moved element in the same commit, before the measuring
 * pass, and a browser refuses focus on a hidden one, so focus fell to {@code <body>}. The pass is a layout effect,
 * so the parked state is never painted.
 *
 * @param {?{x: number, y: number}} box the placed box, or a falsy value
 * @param {boolean} isMeasured whether the pass has run for this frame
 * @returns {object} the style
 */
export function buttonBoxStyle(box, isMeasured) {
  if (!box && !isMeasured) return { left: '-9999px', top: '0px' };
  return labelBoxStyle(box, isMeasured);
}

/**
 * Inside or outside the picked-out warning (the warning lens): {@code 'in'}, {@code 'out'}, or undefined
 * while no lens is on.
 *
 * @param {?Set<string>} warnCovered the names inside the warning, or null
 * @param {string} name a place name
 * @returns {?string} the attribute value
 */
export function warnOf(warnCovered, name) {
  if (!warnCovered) return undefined;
  return warnCovered.has(name) ? 'in' : 'out';
}

/**
 * A faded chip's accessible name says why it is faded; an inside one reads as it always did.
 *
 * @param {string} label the chip's accessible name
 * @param {string} name the place name
 * @param {?Set<string>} warnCovered the names inside the warning, or null
 * @returns {string} the accessible name
 */
export function warnName(label, name, warnCovered) {
  return warnOf(warnCovered, name) === 'out' ? `${label}, ${NOT_IN_WARNING_WORDS}` : label;
}

/**
 * The attributes of an ordinary location chip and the words a screen reader hears for it.
 *
 * @param {object} args {@code spot}, the selection, whether an answer's picks are on the map, the warning
 *   lens set, whether the reader bookmarked the place, {@code words} (the window speaks words) and its
 *   {@code eventType}
 * @returns {object} {@code hasRating}, {@code outside}, {@code tideTier}, {@code ariaLabel} and the
 *   {@code data-*} values
 */
export function placeChipModel(args) {
  const {
    spot, selectedName, askActive, warnCovered, bookmarked, planned, words, eventType,
  } = args;
  const hasRating = Number.isFinite(spot.rating);
  // Outside the reader's sub-regions (the server's `gated`, S5a): a small cross and the name, no star.
  const outside = spot.gated === true;
  // The served PREFERENCE-axis tier; null for "not a coastal slot with a served tide state".
  const tideTier = spot.tideTier ?? null;
  // An aria-label REPLACES the rendered text, so the tide glyph's meaning is spelled out here.
  const base = outside
    ? `${spot.name}, ${OUTSIDE_PICKS_WORDS}`
    : [
      // The word sits straight after the name, where the visible label ends (label in name, WCAG 2.5.3).
      hasRating ? `${spot.name}, ${words ? ratingFace(spot.rating, true, eventType).spoken : `${spot.rating} star`}` : spot.name,
      tideAccessibleClause(tideTier, spot.tideShortfall, spot.tideState, spot.tideTimed),
      bookmarked ? 'bookmarked' : null,
      planned ? 'in your plan' : null,
    ].filter(Boolean).join(', ') + (hasRatedBadge(spot) ? badgeAccessibleClause(spot.myRating) : '');
  return {
    hasRating,
    outside,
    tideTier,
    ariaLabel: warnName(withTopicNames(base, spot.topicMarks), spot.name, warnCovered),
    dataSelected: selectedName === spot.name ? 'true' : undefined,
    dataGated: outside ? 'true' : undefined,
    dataTide: tideTier ?? undefined,
    dataTopicMark: spot.topicMarks ? 'true' : undefined,
    dataAsk: askActive ? 'fade' : undefined,
    dataWarn: warnOf(warnCovered, spot.name),
  };
}

/**
 * The attributes of an Ask PhotoCast pick chip. The accessible name is the card's own.
 *
 * @param {object} args {@code spot} (carrying {@code askPick}), the selection and the warning lens set
 * @returns {object} the {@code aria-label} and the {@code data-*} values
 */
export function pickChipModel(args) {
  const { spot, selectedName, warnCovered } = args;
  const pick = spot.askPick;
  const multi = isMultiRank(pick);
  return {
    ariaLabel: warnName(pick.label, spot.name, warnCovered),
    dataAskRanks: multi ? ranksOf(pick).join(',') : undefined,
    dataMulti: multi ? 'true' : undefined,
    dataAskSelected: pick.selected ? 'true' : undefined,
    dataTopicMark: spot.topicMarks ? 'true' : undefined,
    dataWarn: warnOf(warnCovered, spot.name),
    dataSelected: selectedName === spot.name ? 'true' : undefined,
    ariaCurrent: pick.selected ? 'true' : undefined,
  };
}

/**
 * The attributes of a marked place's badges alone: the name a screen reader hears ("Castlerigg, Fresh snow, Mist"),
 * and the same fade, warning and selection attributes the place's chip would carry. An Ask pick is never faded.
 *
 * @param {object} args {@code spot}, the selection, whether an answer's picks are on the map and the warning lens set
 * @returns {object} {@code ariaLabel} and the {@code data-*} values
 */
export function aloneBadgeModel(args) {
  const {
    spot, selectedName, askActive, warnCovered,
  } = args;
  return {
    ariaLabel: warnName(`${spot.name}, ${topicNamesOf(spot.topicMarks)}`, spot.name, warnCovered),
    dataAsk: askActive && !spot.askPick ? 'fade' : undefined,
    dataWarn: warnOf(warnCovered, spot.name),
    dataSelected: selectedName === spot.name ? 'true' : undefined,
  };
}

/**
 * The words on a stood-down place's label: the cause is dropped on a tiny frame or when none is known.
 *
 * @param {{reason: ?string}} place the stood place
 * @param {boolean} tiny whether the frame is tiny
 * @returns {string} the label text
 */
export function stoodLabelText(place, tiny) {
  const cause = stoodPlaceCauseWord(place.reason);
  return tiny || cause == null ? VERDICT_WORDS.STAND_DOWN : `${VERDICT_WORDS.STAND_DOWN} · ${cause}`;
}

/**
 * The warnings that cover places in a region (WG1), or null.
 *
 * @param {?Map<string, Array<object>>} warnRegions the lines per region name
 * @param {string} rid the region name
 * @returns {?Array<object>} the lines
 */
export function regionWarns(warnRegions, rid) {
  return warnRegions?.get(rid) ?? null;
}

/**
 * The attributes of a region label.
 *
 * @param {object} item the region item
 * @param {object} view {@code regionPicks} (a Map or null), {@code warns} (lines or null) and {@code tiny}
 * @returns {object} {@code warned}, the class name and the {@code data-*} values
 */
export function regionLabelModel(item, view) {
  const { regionPicks, warns, tiny } = view;
  const warned = warns != null && warns.length > 0;
  return {
    warned,
    className: item.standDown ? 'wf-maplab-region wf-maplab-standdown' : 'wf-maplab-region',
    // An Amber or Red warning stands the "hottest region" ink down: a brighter label must not read as approval.
    dataHot: item.hot && !(warned && regionHasSevereWarning(warns)) ? 'true' : undefined,
    dataTiny: tiny ? 'true' : undefined,
    dataStandDown: item.standDown || undefined,
    dataPicks: !item.standDown && regionPicks ? 'true' : undefined,
    dataWarn: warned ? 'true' : undefined,
  };
}

/** A hovered place's rating: its word, or on a past window its stars with the word for that number. */
function tipRating(rating, words, eventType) {
  if (!Number.isFinite(rating)) return null;
  return words ? ratingFace(rating, true, eventType).spoken : `${rating}★ ${verdictWord(rating)}`;
}

/**
 * The tooltip's second line: the event, then the place's rating, or "Outside your sub-regions".
 *
 * @param {object} hover the hovered spot
 * @param {string} eventLabel the active event's label
 * @param {boolean} words whether the window speaks words
 * @param {?string} [eventType] the window's kind
 * @returns {string} the line
 */
export function tipRatingLine(hover, eventLabel, words, eventType) {
  const said = hover.gated === true ? 'Outside your sub-regions' : tipRating(hover.rating, words, eventType);
  return [eventLabel, said].filter(Boolean).join(' · ');
}

/**
 * The tooltip's third line: region, drive time and sky class.
 *
 * @param {object} hover the hovered spot
 * @returns {string} the line
 */
export function tipPlaceLine(hover) {
  return [
    hover.rid,
    Number.isFinite(hover.driveMinutes) ? formatDriveDuration(hover.driveMinutes) : null,
    hover.bortleClass != null ? `sky ${hover.bortleClass}` : null,
  ].filter(Boolean).join(' · ');
}

/**
 * The tooltip's tide line: the canonical heading for the tier, then the served fit phrase.
 *
 * @param {object} hover the hovered spot
 * @returns {string} the line
 */
export function tipTideLine(hover) {
  return `${tideTierHeading(hover.tideTier, hover.tideAssessed, hover.tideTimed)} — ${hover.tideFitPhrase}`;
}

/**
 * A ref callback that files a label's node under {@code key} in a keyed store, and forgets it on unmount.
 *
 * @param {{current: Map<string, Element>}} store a ref holding a Map of nodes
 * @param {string|number} key the label's key
 * @returns {Function} the callback ref
 */
export function storeRef(store, key) {
  return (node) => {
    if (node) store.current.set(key, node);
    else store.current.delete(key);
  };
}

/**
 * Whether the reader bookmarked a place: false until the favourites have loaded and for a spot with no id.
 *
 * @param {{status: string, isPlaceStarred: Function}} favourites the favourites context value
 * @param {{id: ?number}} spot the place
 * @returns {boolean} whether it is starred
 */
export function isBookmarked(favourites, spot) {
  return favourites.status === 'ready' && spot.id != null && favourites.isPlaceStarred(spot.id);
}
