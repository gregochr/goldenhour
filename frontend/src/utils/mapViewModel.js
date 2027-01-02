/**
 * The pure computations behind MapView's long memos and callbacks (code-quality-plan.md §4, MapView phase 1): the
 * rating accessor, the stand-down ground, one label spot, the Ask-pick and topic-ring additions to the label list.
 * Each reads only its arguments, so each can be pinned to exact values; MapView keeps the hooks (`useMemo`,
 * `useCallback`, dependency arrays) and calls these from the same places in the same order.
 */
import { lookupBriefingScore } from './briefingScoreIndex.js';
import { HIGH_WATER } from './mapEvents.js';
import { heatSpotKey } from './heatSpots.js';
import { weatherStoodOf, windowHasEvidence } from './mapStandDown.js';
import { isGatedIn } from './pickScope.js';
import { isCoastalTidalLocation } from './mapCallout.js';
import { tierOf } from './mapTideFit.js';
import { myRatingOf } from './outcomeRatingJoin.js';
import { multiRankLabel } from './askPickChip.js';
import { oneLightWord } from './locationTypes.js';

/** One empty list, shared: a stable identity for "nothing here" (MapView reads it in many places). */
export const EMPTY_POINTS = [];

/** The ruled-out ground when the weather ruled nothing out: one frozen constant, so memo consumers keep identity. */
export const NO_STAND_GROUND = Object.freeze({
  stood: EMPTY_POINTS, entry: null,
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
 * The keys a ruled-out point is held to when the dark-sky pool or the door's spot-set lens narrowed the roster, or
 * null when neither did.
 *
 * @param {?Array} heatSpotPool the dark-sky narrowed pool, or null
 * @param {object} heat the heat roster
 * @param {?Set<string>} focusLensNames the door's spot-set lens, or null
 * @returns {?Set<string>}
 */
function ruledOutGroundKeys(heatSpotPool, heat, focusLensNames) {
  if (!heatSpotPool && !focusLensNames) return null;
  const pool = heatSpotPool || heat.spots || EMPTY_POINTS;
  return new Set((focusLensNames ? pool.filter((s) => focusLensNames.has(s.name)) : pool).map(heatSpotKey));
}

/**
 * The ruled-out ground (big-seas plan F3): the places a window ruled out FOR THE WEATHER, which the field blends at
 * 1 star and the "not rated" hatch gives way to. SOLAR windows only, and gated on the window's own evidence rather
 * than on its best rating.
 *
 * @param {object} args the mode flags, the heat roster and window, the dark-sky pool and the door's lens
 * @returns {object} {@code {entry, stood}}; {@link NO_STAND_GROUND} when there is no evidence to read
 */
export function standGroundFor(args) {
  const { isAstroMode, isAuroraMode, heatOffered, heatWindow, heat, heatSpotPool, focusLensNames } = args;
  if (isAstroMode || isAuroraMode || !heatOffered || !heatWindow) return NO_STAND_GROUND;
  const entry = heat.windowStates?.get(heatWindow.key);
  if (!entry || !windowHasEvidence(entry.states)) return NO_STAND_GROUND;
  const allowed = ruledOutGroundKeys(heatSpotPool, heat, focusLensNames);
  // A stood point carries its join key already (`stoodPointsFor`).
  const stood = allowed
    ? weatherStoodOf(entry.stood).filter((p) => allowed.has(p.key)) : weatherStoodOf(entry.stood);
  if (stood.length === 0) return { ...NO_STAND_GROUND, entry };
  return { entry, stood };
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
    // (`mapTideFit.tierOf`, the good-water fact).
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
    // Whether that water is timed to the light; a good match that is not draws no state and says no landing.
    tideTimed: tide?.aligned === true,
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
 *     {@code focusLensNames} (the door's named set, or null),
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
    // Outside the reader's sub-regions (the server's `gated`): the chip wears a small cross, no star, and is named so;
    // absent (false) for everyone who is not shaped.
    gated: isGatedIn(args.activeStates, loc),
    // The weather ruled this place out for the window (stood-down-is-poor-plan.md): it reads "Poor", with no rating.
    ruledOut: args.ruledOut === true,
    // "Sunrise only" / "Sunset only" where this place is never forecast for the light and holds nothing for it.
    oneLight: rating == null && args.ruledOut !== true ? oneLightWord(loc, args.eventType) : null,
    // In a door's exact set (`focusLensNames`): a one-light place keeps its label at every zoom.
    doorNamed: args.focusLensNames?.has(loc.name) === true,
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
    label: shown.label,
    selected: chosen !== undefined,
    // The pick's own kind, not the window's on screen: it chooses the mark's colour and whether a 5 is Standout.
    eventType: shown.eventType,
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

// ── The marked places' names ──────────────────────────────────────────────────────────────────────────────────

/** The topic type whose structures are marked where they already are in the pool, but never appended. */
const BIG_SEAS_MARK = 'BIG_SEAS';

/** One shared empty list: a place with no marks. */
const NO_MARKS = Object.freeze([]);

/**
 * The served short line a chip prints for one place's card: the first of the chip's served topics' {@code glance.value}
 * (for example "HW 15:42 · 4.4 m"), or null. Never derived here.
 *
 * @param {{topics?: Array<{glance?: {value?: ?string}}>}} chip the topic chip
 * @returns {?string} the served line, or null
 */
function servedDetail(chip) {
  const topic = (chip.topics ?? []).find((t) => t?.glance?.value);
  return topic ? topic.glance.value : null;
}

/**
 * One chip's mark on one place. A family chip's mark carries the kinds that apply AT THIS PLACE (a place with snow on
 * the tops only is not told of fresh snow), each with its own served line, and the chip's one icon.
 */
function markOf(chip, place) {
  if (!chip.kinds) return { type: chip.type, name: chip.name, detail: servedDetail(chip) };
  const kinds = chip.kinds
    .filter((kind) => (kind.places ?? []).some((p) => p.name === place.name))
    .map(({ type, name, detail }) => ({ type, name, detail }));
  return {
    type: chip.type, name: chip.name, detail: null, icon: chip.icon, kinds,
  };
}

/**
 * The places the selected topics mark, with the topics that mark each (map-topics-back-plan.md T2). From the chips
 * whose type is in {@code selectedTypes} (in selection order), skipping whole-sky chips and chips with no places, it
 * returns a Map from a place's key to the ordered list of {@code {type, name, detail}} marking it. Each place gets ONE
 * key whichever way a chip names it: its id when it has one or the catalogue holds it by name, else its name, so two
 * chips naming the same place differently MERGE into one list, in selection order. ({@link marksOf} resolves either.)
 *
 * @param {Array<object>} chips the topic chips on the row ({@code type}, {@code name}, {@code topics},
 *     {@code wholeSky} and {@code places}, each place {@code id?} and {@code name})
 * @param {Array<string>} selectedTypes the selected topic types, in selection order
 * @param {Array<{id: number, name: string}>} [locations] the catalogue, to canonicalise a place named without its id
 * @returns {Map<(number|string), Array<{type: string, name: string, detail: ?string}>>} the marks by place key
 */
export function topicMarksFor(chips, selectedTypes, locations = []) {
  const marks = new Map();
  const idByName = new Map(locations.filter((l) => l.id != null).map((l) => [l.name, l.id]));
  for (const type of selectedTypes) {
    const chip = chips.find((c) => c.type === type);
    if (!chip || chip.wholeSky || !Array.isArray(chip.places)) continue;
    for (const place of chip.places) {
      const key = place.id ?? idByName.get(place.name) ?? place.name;
      if (key == null) continue;
      const list = marks.get(key) ?? [];
      if (list.some((mark) => mark.type === chip.type)) continue;
      list.push(markOf(chip, place));
      marks.set(key, list);
    }
  }
  return marks;
}

/**
 * The marks of one place: by its id first, then by its name, then (for a mark keyed by id) through the catalogue, so
 * a spot that carries only a name still finds them.
 *
 * @param {Map<(number|string), Array<object>>} marks {@link topicMarksFor}'s result
 * @param {Map<number, object>} locationsById the catalogue by id
 * @param {?{id: ?number, name: string}} place the place
 * @returns {Array<object>} the marks, empty when it has none
 */
export function marksOf(marks, locationsById, place) {
  if (!place || marks.size === 0) return NO_MARKS;
  const byId = place.id != null ? marks.get(place.id) : undefined;
  if (byId) return byId;
  const byName = marks.get(place.name);
  if (byName) return byName;
  for (const [key, list] of marks) {
    if (typeof key === 'number' && locationsById.get(key)?.name === place.name) return list;
  }
  return NO_MARKS;
}

/**
 * The label spots plus the names of the places the selected topics mark. A marked spot carries {@code topicMarks}
 * (offered first by {@code chipCandidates}, exempt from {@code omitUnrated}, not dimmed); an unmarked spot carries no
 * {@code topicMarks} key at all (an empty array is truthy and every gate tests truthiness). A spot is APPENDED for
 * each marked place the reader's filters dropped (the symbol is drawn past those filters and a symbol with no name
 * does not say where to go), carrying {@code topicMarkAdded} so the region labels ignore it. A place is "already
 * there" if EITHER its id or its name is. No catalogue row or no finite coordinates, no spot. A place marked only by
 * Big seas is marked where it already is but never appended: its structures are named by the big-seas chips. With
 * nothing marked this is the SAME {@code labelSpots} reference, so nothing downstream re-runs.
 *
 * @param {object} args {@code labelSpots}, {@code marks} ({@link topicMarksFor}'s result), {@code locationsById},
 *     {@code locations} and {@code spotOf}
 * @returns {Array<object>} the spots
 */
export function markedSpotsFor({
  labelSpots, marks, locationsById, locations, spotOf,
}) {
  if (marks.size === 0) return labelSpots;
  const spots = labelSpots.map((spot) => {
    const list = marksOf(marks, locationsById, spot);
    return list.length > 0 ? { ...spot, topicMarks: list } : spot;
  });
  const haveIds = new Set(labelSpots.map((spot) => spot.id).filter((id) => id != null));
  const haveNames = new Set(labelSpots.map((spot) => spot.name));
  for (const [key, list] of marks) {
    if (list.every((mark) => mark.type === BIG_SEAS_MARK)) continue;
    const loc = typeof key === 'number' ? locationsById.get(key) : locations.find((l) => l.name === key);
    if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) continue;
    if (haveNames.has(loc.name) || (loc.id != null && haveIds.has(loc.id))) continue;
    haveNames.add(loc.name);
    if (loc.id != null) haveIds.add(loc.id);
    spots.push({ ...spotOf(loc), topicMarks: list, topicMarkAdded: true });
  }
  return spots;
}

/** One shared empty list for {@link markOnlySpotsFor}. */
const NO_MARK_ONLY = Object.freeze([]);

/**
 * The places only Big seas marks that are absent from the label spots (stood down, under the star floor, or filtered
 * out): each is returned as a spot carrying {@code topicMarks} and {@code topicMarkAdded}, for the label layer's
 * badges alone and for nothing else (it never becomes a chip, a region label or a stood-down name). The same empty
 * array when there is none.
 *
 * @param {object} args {@code labelSpots}, {@code marks}, {@code locationsById}, {@code locations} and {@code spotOf}
 * @returns {Array<object>} the mark-only spots
 */
export function markOnlySpotsFor({
  labelSpots, marks, locationsById, locations, spotOf,
}) {
  if (marks.size === 0) return NO_MARK_ONLY;
  const haveIds = new Set(labelSpots.map((spot) => spot.id).filter((id) => id != null));
  const haveNames = new Set(labelSpots.map((spot) => spot.name));
  const out = [];
  for (const [key, list] of marks) {
    if (!list.every((mark) => mark.type === BIG_SEAS_MARK)) continue;
    const loc = typeof key === 'number' ? locationsById.get(key) : locations.find((l) => l.name === key);
    if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) continue;
    if (haveNames.has(loc.name) || (loc.id != null && haveIds.has(loc.id))) continue;
    out.push({ ...spotOf(loc), topicMarks: list, topicMarkAdded: true });
  }
  return out.length > 0 ? out : NO_MARK_ONLY;
}

