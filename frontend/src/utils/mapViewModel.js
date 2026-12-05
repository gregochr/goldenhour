/**
 * The pure computations behind MapView's long memos and callbacks (code-quality-plan.md §4, MapView phase 1): the
 * rating accessor, the stand-down ground, one label spot, the Ask-pick and topic-ring additions to the label list.
 * Each reads only its arguments, so each can be pinned to exact values; MapView keeps the hooks (`useMemo`,
 * `useCallback`, dependency arrays) and calls these from the same places in the same order.
 */
import { lookupBriefingScore } from './briefingScoreIndex.js';
import { HIGH_WATER } from './mapEvents.js';
import { heatSpotKey } from './heatSpots.js';
import { standDownRegions, weatherStoodOf, windowHasEvidence } from './mapStandDown.js';
import { isGatedIn } from './pickScope.js';
import { isCoastalTidalLocation } from './mapCallout.js';
import { tierOf } from './mapTideFit.js';
import { myRatingOf } from './outcomeRatingJoin.js';
import { multiRankLabel } from './askPickChip.js';

/** One empty list, shared: a stable identity for "nothing here" (MapView reads it in many places). */
export const EMPTY_POINTS = [];

/** The stand-down ground when a window stood nothing down: one frozen constant, so memo consumers keep identity. */
export const NO_STAND_GROUND = Object.freeze({
  stood: EMPTY_POINTS, regions: EMPTY_POINTS, entry: null,
});

// ── The rating accessor ───────────────────────────────────────────────────────────────────────────────────────

/**
 * The stars a night (astro or aurora) window answers for one place.
 *
 * <p>Aurora prefers the stored DB results and falls back to the live state cache, but ONLY for the night in progress,
 * which is the only night that cache has ever described. Astro reads its own scores.
 *
 * @param {string} eventType {@code 'AURORA'} or {@code 'ASTRO'}
 * @param {string} name the place's name
 * @param {object} night the stored aurora results, the live flag, the live aurora scores and the astro scores
 * @returns {?number} the stars, or null
 */
function nightRating(eventType, name, night) {
  if (eventType === 'AURORA') {
    return night.storedAuroraResults[name]?.stars
      ?? (night.liveAuroraOnScreen ? night.auroraScores[name]?.stars : null)
      ?? null;
  }
  return night.astroScores[name]?.stars ?? null;
}

/**
 * The forecast rating for a location on the current date/event: the one copy of the precedence (briefing score wins,
 * then the forecast row; a past window reads the forecast row alone; a window the EV list has no row for, and the
 * daylight High-water row, answer null).
 *
 * @param {object} args {@code loc}, {@code eventType}, {@code date}, {@code briefingScoreIndex}, {@code activeWindowPast},
 *     the night inputs ({@code storedAuroraResults}, {@code liveAuroraOnScreen}, {@code auroraScores},
 *     {@code astroScores}) and {@code solarWindowOnScreen}, a function asked only for a solar window
 * @returns {?number} the stars, or null
 */
export function ratingForLocation(args) {
  const { loc, eventType, date } = args;
  if (eventType === 'AURORA' || eventType === 'ASTRO') return nightRating(eventType, loc.name, args);
  // The daylight High-water row is not a window the forecast scores: no stars, from any source.
  if (eventType === HIGH_WATER) return null;
  // Nothing to answer for a window this tab has no row for.
  if (!args.solarWindowOnScreen()) return null;
  // ⚠️ A PAST window reads the forecast row ALONE (outcome-rating-plan.md §2 #2), never the briefing score index.
  const briefingScore = args.activeWindowPast
    ? null : lookupBriefingScore(args.briefingScoreIndex, loc.name, date, eventType);
  const dayData = loc.forecastsByDate.get(date);
  const forecast = eventType === 'SUNRISE' ? dayData?.sunrise : dayData?.sunset;
  return briefingScore?.rating ?? forecast?.rating ?? null;
}

// ── The stand-down ground ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The spot pool the stand-down ground reads, narrowed by the door's spot-set lens, and the key set the stood points
 * are held to (null when nothing narrowed the pool).
 *
 * @param {object} heat the heat roster
 * @param {?Array} heatSpotPool the dark-sky narrowed pool, or null
 * @param {?Set<string>} focusLensNames the door's spot-set lens, or null
 * @returns {{pool: Array, allowed: ?Set<string>}} the pool and the allowed keys
 */
function standGroundPool(heat, heatSpotPool, focusLensNames) {
  let pool = heatSpotPool || heat.spots || EMPTY_POINTS;
  const lensKeys = focusLensNames
    ? new Set(pool.filter((s) => focusLensNames.has(s.name)).map(heatSpotKey)) : null;
  if (lensKeys) pool = pool.filter((s) => lensKeys.has(heatSpotKey(s)));
  const allowed = heatSpotPool || lensKeys ? new Set(pool.map(heatSpotKey)) : null;
  return { pool, allowed };
}

/**
 * The stand-down ground (big-seas plan F3): the places a window stood down FOR THE WEATHER, the rated points the
 * hatch's mask yields to, and the regions that earn a "stood down" label. SOLAR windows only, and gated on the
 * window's own evidence rather than on its best rating.
 *
 * @param {object} args the mode flags, the heat roster and window, the dark-sky pool, the door's lens, and the
 *     inputs of {@code standDownRegions} ({@code regionVerdictIndex}, {@code date}, {@code eventType})
 * @returns {object} {@code {entry, stood, regions}}; {@link NO_STAND_GROUND} when nothing stood down
 */
export function standGroundFor(args) {
  const { isAstroMode, isAuroraMode, heatOffered, heatWindow, heat, heatSpotPool, focusLensNames } = args;
  if (isAstroMode || isAuroraMode || !heatOffered || !heatWindow) return NO_STAND_GROUND;
  const entry = heat.windowStates?.get(heatWindow.key);
  if (!entry || !windowHasEvidence(entry.states)) return NO_STAND_GROUND;
  const { pool, allowed } = standGroundPool(heat, heatSpotPool, focusLensNames);
  // A stood point carries its join key already (`stoodPointsFor`); a rated point is joined as ever.
  const stood = allowed
    ? weatherStoodOf(entry.stood).filter((p) => allowed.has(p.key)) : weatherStoodOf(entry.stood);
  if (stood.length === 0) return { ...NO_STAND_GROUND, entry };
  return {
    entry,
    stood,
    regions: standDownRegions({
      stood,
      spots: pool,
      states: entry.states,
      served: !heatWindow.past,
      regionVerdictIndex: args.regionVerdictIndex,
      date: args.date,
      targetType: args.eventType,
    }),
  };
}

// ── One label spot ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The tide-facing fields of a label spot that ride the phone tide-visibility gate, all read off the served
 * {@code tide} entry and never derived.
 *
 * <p>⚠️ The phone tide-visibility rule's ONE gate (map-mobile-sheet-plan.md §1 #6, §3 M5 task 2): {@code tideCuesOn}
 * is true unconditionally on desktop/tablet, so the null only ever fires on a phone whose mode/verdict/viewport
 * combination says "hide". Every consumer gates on {@code tideTier} first, so that is the single null they inherit.
 *
 * @param {?object} tide the tide-alignment entry for the window, or undefined
 * @param {boolean} tideCuesOn whether tide cues are drawn at all
 * @returns {object} {@code tideTier}, {@code tideShortfall} and {@code tideFitPhrase}
 */
function gatedTideFields(tide, tideCuesOn) {
  return {
    // Tide-window increment (T3): this WINDOW's served preference-axis tier - never derived here
    // (`mapTideFit.tierOf`, the `tideAligned` axis).
    tideTier: tideCuesOn ? tierOf(tide) : null,
    tideShortfall: tideCuesOn ? (tide?.shortfall ?? null) : null,
    // The block body T4's tooltip reads for BOTH tiers (tide-window-plan.md §3 T4 item 4).
    tideFitPhrase: tideCuesOn ? (tide?.fitPhrase ?? null) : null,
  };
}

/**
 * The tide-facing fields of a label spot, all read off the served {@code tide} entry and never derived.
 *
 * @param {object} loc the catalogue location
 * @param {?object} tide the tide-alignment entry for the window, or undefined
 * @param {?number} rating the window's rating for the place
 * @param {boolean} tideCuesOn whether tide cues are drawn at all
 * @returns {object} the tide fields
 */
function spotTideFields(loc, tide, rating, tideCuesOn) {
  const gated = gatedTideFields(tide, tideCuesOn);
  return {
    // Bundle rev 2's tide-chip tweak: the glyph, the label-budget tiebreaker and the tooltip's third line all read
    // `onTheLight`; the phrase is carried alongside rather than re-derived (the backend formats all clock prose).
    onTheLight: Boolean(tide?.onTheLight),
    nearestSolarOffsetPhrase: tide?.onTheLight ? (tide.phrase ?? null) : null,
    // The location's own configured want, and whether it is coastal-and-tidal at all.
    tideTypes: loc.tideType ?? [],
    coastal: isCoastalTidalLocation(loc),
    tideTier: gated.tideTier,
    tideShortfall: gated.tideShortfall,
    // The served state at the light this window (tide-window-plan.md §4 #21): the match glyph's own letter.
    tideState: tide?.state ?? null,
    // Whether the light was ASSESSED for this location in this window (window-tide-facts-plan §4.2): a sky rating
    // or a combined rating exists. Only then may a tide miss be headed "wrong water, not wrong light".
    tideAssessed: tide?.skyRating != null || rating != null,
    tideFitPhrase: gated.tideFitPhrase,
  };
}

/**
 * One label spot, MapLabels' own row for a location, joined with the window's rating.
 *
 * <p>⚠️ {@code id} is load-bearing for {@code mapTideFit.nextAlignedRow}'s id-first lookup (tide-window-plan.md T3):
 * without it every strip next-fit scan silently falls through to a name-only join, which two roster entries sharing
 * a display name would conflate. Null rather than omitted, matching {@code lookupForWindow}'s own contract.
 *
 * @param {object} args {@code loc}, {@code tide}, {@code rating}, {@code driveMinutes}, {@code tideCuesOn},
 *     {@code activeStates} (the shaped body's place states), and for the reader's own rating of a past window
 *     {@code activeWindowPast}, {@code outcomeRatings}, {@code date} and {@code eventType}
 * @returns {object} the spot
 */
export function buildSpot(args) {
  const { loc, tide, rating } = args;
  return {
    id: loc.id ?? null,
    name: loc.name,
    lat: loc.lat,
    lng: loc.lon,
    rid: loc.regionName || '',
    rating,
    // Outside the reader's sub-regions (the server's `gated`): the chip wears a grey dot, no star, and is named so;
    // absent (false) for everyone who is not shaped.
    gated: isGatedIn(args.activeStates, loc),
    bortleClass: loc.bortleClass ?? null,
    driveMinutes: args.driveMinutes,
    ...spotTideFields(loc, tide, rating, args.tideCuesOn),
    // The reader's OWN outcome rating for this place in the window on screen - `1..5`, `'NOT_SEEN'` or null
    // (outcome-rating-plan.md §2 #6, O4b). Set ONLY on a past window; a per-user join, never a derivation.
    myRating: args.activeWindowPast
      ? myRatingOf(args.outcomeRatings, loc.id, args.date, args.eventType) : null,
  };
}

// ── Ask PhotoCast's picks on the label list ───────────────────────────────────────────────────────────────────

/**
 * The picks grouped by the place they name, in rank order. A pick whose location the catalogue does not hold, or
 * holds without coordinates, has nowhere to be drawn and is skipped. Identity is id first, name second.
 *
 * @param {Array<object>} askPicks the picks
 * @param {Array<object>} locations the catalogue
 * @returns {Map<string, {loc: object, picks: Array<object>}>} one entry per place, keyed by name
 */
function groupAskPicksByPlace(askPicks, locations) {
  const byPlace = new Map();
  for (const pick of [...askPicks].sort((a, b) => a.rank - b.rank)) {
    const loc = locations.find((l) => l.id === pick.locationId)
      ?? locations.find((l) => l.name === pick.name);
    if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) continue;
    if (!byPlace.has(loc.name)) byPlace.set(loc.name, { loc, picks: [] });
    byPlace.get(loc.name).picks.push(pick);
  }
  return byPlace;
}

/**
 * The {@code askPick} a chip carries: the facts of the chosen pick (else the lowest rank's), and for a place that won
 * MORE than one pick every rank it won with the one selected.
 *
 * @param {object} loc the place
 * @param {Array<object>} picks its picks, in rank order
 * @param {?number} askSelectedRank the rank the reader selected
 * @returns {object} the {@code askPick}
 */
function askPickFor(loc, picks, askSelectedRank) {
  const chosen = picks.find((p) => p.rank === askSelectedRank);
  const shown = chosen ?? picks[0];
  const askPick = {
    rank: picks[0].rank,
    shortWindow: shown.shortWindow,
    rating: shown.rating,
    verdict: shown.verdict,
    label: shown.label,
    selected: chosen !== undefined,
  };
  if (picks.length > 1) {
    askPick.ranks = picks.map((p) => p.rank);
    askPick.selectedRank = chosen?.rank ?? null;
    askPick.label = multiRankLabel(askPick, loc.name, picks.map((p) => p.label));
  }
  return askPick;
}

/**
 * Ask PhotoCast's picks on the spot list (F3, plan §2.7): every pick is on the map, so a spot the reader's floor,
 * chips or scope removed is APPENDED (the pick rides on it as {@code askPick}) and one already there is replaced by a
 * copy carrying it. Mutates and returns {@code spots}.
 *
 * @param {Array<object>} spots the label spots so far
 * @param {object} args {@code askPicks}, {@code askSelectedRank}, {@code locations} and {@code spotOf}
 * @returns {Array<object>} {@code spots}
 */
export function addAskPickSpots(spots, { askPicks, askSelectedRank, locations, spotOf }) {
  for (const { loc, picks } of groupAskPicksByPlace(askPicks, locations).values()) {
    const askPick = askPickFor(loc, picks, askSelectedRank);
    const at = spots.findIndex((s) => s.name === loc.name);
    if (at >= 0) spots[at] = { ...spots[at], askPick };
    else spots.push({ ...spotOf(loc), askPick });
  }
  return spots;
}

// ── The ringed places' names ──────────────────────────────────────────────────────────────────────────────────

/**
 * The spots with each ringed place marked {@code topicRing} (offered first by {@code chipCandidates}, exempt from
 * {@code omitUnrated}, not dimmed). Identity is id first, name second.
 *
 * @param {Array<object>} labelSpots the label spots
 * @param {Array<object>} topicRingPlaces the places a topic rings
 * @returns {Array<object>} a new list
 */
function markRingedSpots(labelSpots, topicRingPlaces) {
  const ringedIds = new Set();
  const ringedNames = new Set();
  for (const place of topicRingPlaces) {
    if (place.id != null) ringedIds.add(place.id);
    ringedNames.add(place.name);
  }
  const isRinged = (spot) => ringedNames.has(spot.name) || (spot.id != null && ringedIds.has(spot.id));
  return labelSpots.map((spot) => (isRinged(spot) ? { ...spot, topicRing: true } : spot));
}

/**
 * The label spots plus the names of the places a topic rings, including a spot APPENDED for each ringed place the
 * reader's filters dropped (the ring is drawn past those filters and a ring with no name does not say where to go).
 * Appended spots carry {@code topicRingAdded} so the region labels ignore them. A place is "already there" if EITHER
 * its id or its name is. No catalogue row or no finite coordinates, no spot.
 *
 * @param {object} args {@code labelSpots}, {@code topicRingPlaces}, {@code locationsById}, {@code locations} and
 *     {@code spotOf}
 * @returns {Array<object>} the spots
 */
export function ringedSpotsFor({ labelSpots, topicRingPlaces, locationsById, locations, spotOf }) {
  const spots = markRingedSpots(labelSpots, topicRingPlaces);
  const haveIds = new Set(labelSpots.map((spot) => spot.id).filter((id) => id != null));
  const haveNames = new Set(labelSpots.map((spot) => spot.name));
  for (const place of topicRingPlaces) {
    const loc = (place.id != null ? locationsById.get(place.id) : undefined)
      ?? locations.find((l) => l.name === place.name);
    if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) continue;
    if (haveNames.has(place.name) || haveNames.has(loc.name)
      || (place.id != null && haveIds.has(place.id)) || (loc.id != null && haveIds.has(loc.id))) continue;
    haveNames.add(loc.name);
    if (loc.id != null) haveIds.add(loc.id);
    spots.push({ ...spotOf(loc), topicRing: true, topicRingAdded: true });
  }
  return spots;
}
