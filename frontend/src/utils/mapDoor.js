// The Plan->Map door's producer side (overlay convergence, `docs/engineering/overlay-convergence-plan.md`
// section 3 C1): turns whatever a Plan-tab producer hands `onShowOnMap` into ONE normalised trigger,
// and a normalised trigger into the structured `source:'plan'` door `openMapTabFromPlan` (`hooks/useMapHandoffs.js`) sends -
// carrying every field the overlay's seven triggers carried. Pure; no React.
//
// Overlay convergence C5 retired the overlay's renderer; its pure RESOLUTION (which spot a door
// opens, which spot set it narrows to, what it is called) lives here as `resolveDoor`.
import { DARK_SKY_THRESHOLD } from './darkSky.js';
import { NEIGHBOUR_NAMED_FLOOR } from './windowFirstCards.js';
import { dayName } from './dayNames.js';
import { formatDate } from './intlFormat.js';

/** Formats an ISO datetime's clock time as "HH:MM" (local London), or '' when absent. */
function formatClock(iso) {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return '';
  return formatDate(d, 'en-GB', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/London',
  });
}

/** The lower-case event word for a headline ("sunrise", "sunset"). */
function eventWord(eventType) {
  return eventType === 'SUNRISE' ? 'sunrise' : eventType === 'SUNSET' ? 'sunset' : (eventType || '').toLowerCase();
}

/** The briefing (batch) score for a location on a date+event, or null. Keys end with |date|event|name. */
function briefingScoreFor(briefingScores, loc, date, eventType) {
  if (!briefingScores || briefingScores.size === 0) return null;
  const suffix = `|${date}|${eventType}|${loc.name}`;
  for (const [key, val] of briefingScores) {
    if (key.endsWith(suffix)) return val;
  }
  return null;
}

/** The key {@link outlierKeysOf} and {@link resolveDoor} share: one slot, by name, date and event. */
function outlierKey(locationName, date, eventType) {
  return `${locationName}|${date}|${eventType}`;
}

/**
 * One region's slots as `name|date|targetType` keys onto {@code keys}: a slot counts only when the served
 * briefing marked it `neighbourOutlier === true` and it names its location.
 *
 * @param {Set<string>} keys the set to add to
 * @param {?Array} slots the region's slots
 * @param {string} date the day's date
 * @param {string} targetType the event summary's target type
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function addOutlierKeys(keys, slots, date, targetType) {
  for (const slot of slots || []) {
    if (slot?.neighbourOutlier === true && slot.locationName) {
      keys.add(outlierKey(slot.locationName, date, targetType));
    }
  }
}

/**
 * One event summary's outlier keys onto {@code keys}, walking its regions in order.
 *
 * @param {Set<string>} keys the set to add to
 * @param {?{regions: ?Array, targetType: string}} es the event summary
 * @param {string} date the day's date
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function addEventSummaryOutlierKeys(keys, es, date) {
  for (const region of es?.regions || []) {
    addOutlierKeys(keys, region?.slots, date, es.targetType);
  }
}

/**
 * The served briefing's neighbour-outlier marks, as a Set of `name|date|targetType` keys, for
 * {@link resolveDoor}'s `ctx.outlierKeys`. The flag exists only on the served briefing's slots
 * (`BriefingSlot.neighbourOutlier`, `TRUE` or absent, set at serve time by the neighbour guard);
 * `GET /api/briefing/evaluate/scores`, which `briefingScores` comes from, carries no such flag.
 * Keyed by location NAME because the door resolves spots by name. A filter over a served flag.
 *
 * @param {?{days: ?Array}} briefing the served briefing (`days -> eventSummaries -> regions -> slots`)
 * @returns {Set<string>} possibly empty; never null
 */
export function outlierKeysOf(briefing) {
  const keys = new Set();
  for (const day of briefing?.days || []) {
    for (const es of day?.eventSummaries || []) {
      addEventSummaryOutlierKeys(keys, es, day.date);
    }
  }
  return keys;
}

/** Star rating for a location on a date+event: briefing score wins, else the forecast rating. */
function ratingFor(loc, date, eventType, briefingScores) {
  // The daylight High-water row is never a door's window and carries no light score; without this the
  // `: sunset` fallback below would hand it the sunset's.
  if (eventType === 'HIGH_WATER') return null;
  const bs = briefingScoreFor(briefingScores, loc, date, eventType);
  if (bs?.rating != null) return bs.rating;
  const day = loc.forecastsByDate?.get?.(date);
  const forecast = eventType === 'SUNRISE' ? day?.sunrise : day?.sunset;
  return forecast?.rating ?? null;
}

/** The solar event instant a location serves for a date+event, or null. */
function solarTimeFor(loc, date, eventType) {
  if (eventType === 'HIGH_WATER') return null;
  const day = loc.forecastsByDate?.get?.(date);
  const forecast = eventType === 'SUNRISE' ? day?.sunrise : day?.sunset;
  return forecast?.solarEventTime ?? null;
}

/**
 * The spots of a roster whose {@code name} is in {@code names} — the one name-to-spot join the
 * Map's doors and the topic chips' rings share (hot-topics-by-day-plan §1.1: M1 extends this
 * joiner rather than writing a second). Names are compared byte-identically, never normalised
 * ({@code heatSpots.js} records why); a name with no spot in the roster (a disabled place) simply
 * does not join.
 *
 * @param {?Array<{name: string}>} spots the roster to join against
 * @param {?Array<string>} names the served {@code locationNames}
 * @returns {Array<object>} the roster's spots named in {@code names}, in roster order; empty when
 *          {@code names} is empty
 */
export function spotsNamed(spots, names) {
  const wanted = new Set(Array.isArray(names) ? names : []);
  if (wanted.size === 0) return [];
  return (Array.isArray(spots) ? spots : []).filter((spot) => wanted.has(spot?.name));
}

/**
 * The door a `warning`, `astro` or `aurora` trigger resolves to, or null for every other kind.
 *
 * <p>⚠️ Aurora claims LESS than every other trigger, deliberately. `ratingFor` and `solarTimeFor` both
 * resolve a non-SUNRISE event to the SUNSET forecast, so asking them about an AURORA trigger would return
 * that evening's sunset rating and sunset clock time dressed as aurora facts. There is no star rating for
 * an aurora and no solar time for one, so: no time, and no count of the roster (§6 - a count of our own
 * locations is not a fact about tonight).
 *
 * <p>A warning's places (weather-warnings-plan.md section 16.6, WW3): the window is a starting point only
 * (the warning's first day inside the horizon, at sunset); the Map's own entry step keeps it or moves to
 * the first window the warning applies to. Nothing is named, fitted or filtered here.
 *
 * @param {object} trigger a normalised trigger
 * @param {*} date the trigger's date
 * @param {*} eventType the trigger's event type
 * @returns {?object} a {@link resolveDoor} result, or null
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function resolveFixedKindDoor(trigger, date, eventType) {
  if (trigger.kind === 'warning') {
    return { title: null, subLine: null, focus: null, handoff: { eventType, date } };
  }
  if (trigger.kind === 'astro') {
    // A night's own address (`#map/<date>/night`) reopens the astro night: a night row, no solar facts, no fit-bounds.
    return { title: null, subLine: null, focus: null, handoff: { eventType: 'ASTRO', date } };
  }
  if (trigger.kind === 'aurora') {
    return {
      title: 'Aurora tonight',
      subLine: null,
      // No fit-bounds: the pins that matter are wherever it is dark and clear, which this function
      // cannot know.
      focus: null,
      handoff: { eventType: 'AURORA', date },
    };
  }
  return null;
}

/**
 * The enabled spots a Coming-up card's action selects: the dark-sky ones (the Bortle-class toggle, which
 * has no `locationType` of its own), those of a `filterAction` `locationType`, or every enabled spot.
 *
 * @param {object} trigger a `further-ahead` trigger
 * @param {Array<object>} enabled the enabled, placed locations
 * @returns {Array<object>} the matching locations, in roster order
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function furtherAheadMatches(trigger, enabled) {
  if (trigger.darkSky) {
    return enabled.filter((l) => l.bortleClass != null && l.bortleClass <= DARK_SKY_THRESHOLD);
  }
  if (trigger.filterAction) {
    return enabled.filter((l) => (l.locationType || []).includes(trigger.filterAction));
  }
  return enabled;
}

/**
 * The headline of a Coming-up door: its label, else the dark-sky or filter wording, else "Further ahead".
 *
 * @param {object} trigger a `further-ahead` trigger
 * @returns {string} the title
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function furtherAheadTitle(trigger) {
  return trigger.label || (trigger.darkSky ? 'Dark-sky spots' : trigger.filterAction) || 'Further ahead';
}

/**
 * "N region(s)" for the spots a Coming-up door selects, or null when none has a region name.
 *
 * @param {Array<object>} matches the selected locations
 * @returns {?string} e.g. "1 region", "3 regions"
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function regionCountLine(matches) {
  const regions = new Set(matches.map((l) => l.regionName).filter(Boolean));
  return regions.size > 0 ? `${regions.size} ${regions.size === 1 ? 'region' : 'regions'}` : null;
}

/**
 * Coming up (D8) - a chronology card's action: filter the map and fit to the matching pins. Three cases,
 * decided by the card's door kind: `filterAction` (a `locationType`, e.g. `SEASCAPE`), `darkSky`, or
 * NEITHER - a plan chip, which filters nothing and shows every visible location (plan §11.26). The first
 * two name their spots (`focus.names`, a temporary named lens on the tab); "every spot" is NOT a
 * selection, so the unfiltered arm passes `focus: { points }` with NO `names`. The `date` IS carried,
 * deliberately - this never calls `ratingFor`/`solarTimeFor` for it, so a Coming-up date past Plan's
 * four-day horizon cannot dress "no data" as "stand down".
 *
 * @param {object} trigger a `further-ahead` trigger
 * @param {Array<object>} enabled the enabled, placed locations
 * @param {*} date the trigger's date
 * @returns {object} a {@link resolveDoor} result
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function resolveFurtherAheadDoor(trigger, enabled, date) {
  const unfiltered = !trigger.darkSky && !trigger.filterAction;
  const matches = furtherAheadMatches(trigger, enabled);
  const points = matches.map((l) => [l.lat, l.lon]);
  return {
    title: furtherAheadTitle(trigger),
    subLine: regionCountLine(matches),
    focus: points.length > 0
      ? { points, ...(unfiltered ? {} : { names: matches.map((l) => l.name) }) }
      : null,
    handoff: { filterAction: trigger.darkSky ? null : trigger.filterAction, darkSky: !!trigger.darkSky, date },
  };
}

/** The clock suffix a headline carries: `· HH:MM`, or '' when there is no time. */
function clockSuffix(time) {
  return time && `· ${time}`;
}

/**
 * "Sat sunset · 20:49": the day word, the event word and the clock, space-joined, empty parts dropped.
 *
 * @param {string} dl the day label
 * @param {?string} eventType SUNRISE, SUNSET or another event
 * @param {string} time the "HH:MM" clock or ''
 * @returns {string} the sub-line
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function dayEventLine(dl, eventType, time) {
  return [dl, eventWord(eventType), clockSuffix(time)].filter(Boolean).join(' ');
}

/**
 * "Label · Sat": a hot-topic label and the day label, dot-joined, empty parts dropped.
 *
 * @param {?string} label the trigger's label
 * @param {string} dl the day label
 * @returns {string} the sub-line ('' when both are empty)
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function labelDayLine(label, dl) {
  return [label, dl].filter(Boolean).join(' · ');
}

/**
 * Location - a specific spot: its name as the headline, its day, event and solar clock as the sub-line.
 *
 * @param {object} trigger a `location` trigger
 * @param {Array<object>} enabled the enabled, placed locations
 * @param {{date: *, eventType: *}} slot the door's slot
 * @param {string} dl the day label
 * @returns {object} a {@link resolveDoor} result
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function resolveLocationDoor(trigger, enabled, slot, dl) {
  const { date, eventType } = slot;
  const loc = enabled.find((l) => l.name === trigger.locationName);
  const time = formatClock(loc ? solarTimeFor(loc, date, eventType) : null);
  return {
    title: trigger.locationName,
    subLine: dayEventLine(dl, eventType, time),
    focus: null,
    handoff: { eventType, locationName: trigger.locationName, date },
  };
}

/**
 * The spots a region or event trigger gathers before rating: a region trigger's own region, else every
 * enabled spot (an event trigger covers every region). `trigger.locationNames`, when present, then
 * restricts to exact qualifying spots (elevated / coastal / dark-sky ...) unless none of them is on the
 * roster. Producer-less today (the Hot topics door that set it was deleted in the Coming up redesign's
 * P6, `coming-up-plan.md` D7); kept because `kind:'event'` shares this path, so a future producer has
 * somewhere to plug in without a schema change.
 *
 * @param {object} trigger a `region` or `event` trigger
 * @param {Array<object>} enabled the enabled, placed locations
 * @returns {Array<object>} the candidate spots, in roster order
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function gatherCandidates(trigger, enabled) {
  const candidates = trigger.kind === 'region' && trigger.region
    ? enabled.filter((l) => l.regionName === trigger.region)
    : enabled;
  if (!(trigger.locationNames && trigger.locationNames.length)) return candidates;
  const restricted = spotsNamed(candidates, trigger.locationNames);
  return restricted.length > 0 ? restricted : candidates;
}

/**
 * The rated spots of {@code candidates} (with their rating) in order, or, when none is rated, every
 * candidate with a null rating.
 *
 * @param {Array<object>} candidates the gathered spots
 * @param {{date: *, eventType: *, briefingScores: Map}} slot the door window and score source
 * @returns {Array<{loc: object, rating: ?number}>} the pool, never empty unless {@code candidates} is
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function ratedPool(candidates, slot) {
  const rated = candidates
    .map((l) => ({ loc: l, rating: ratingFor(l, slot.date, slot.eventType, slot.briefingScores) }))
    .filter((r) => r.rating != null);
  return rated.length > 0 ? rated : candidates.map((l) => ({ loc: l, rating: null }));
}

/**
 * A region trigger with several qualifying spots named -> show just those, fit to bounds.
 *
 * @param {object} trigger a `region` or `event` trigger carrying `locationNames`
 * @param {{date: *, eventType: *}} slot the door's slot
 * @param {string} dl the day label
 * @param {object} g the gathered pool: `{pool, titleRegion, filterAction, qualifyingNames}`
 * @returns {object} a {@link resolveDoor} result
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function qualifyingSetDoor(trigger, slot, dl, g) {
  return {
    title: g.titleRegion || trigger.label || 'On the map',
    subLine: labelDayLine(trigger.label, dl) || null,
    focus: { points: g.pool.map((r) => [r.loc.lat, r.loc.lon]), names: g.qualifyingNames },
    handoff: { eventType: slot.eventType, date: slot.date, filterAction: g.filterAction },
  };
}

/**
 * A sunrise or sunset, or a set spanning regions -> fit to all rated pins, no spot opened.
 *
 * @param {{date: *, eventType: *}} slot the door's slot
 * @param {string} dl the day label
 * @param {object} g the gathered pool: `{pool, time, regionsInvolved}`
 * @returns {object} a {@link resolveDoor} result
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function multiRegionDoor(slot, dl, g) {
  const { date, eventType } = slot;
  return {
    title: `${dl} ${eventWord(eventType)}`.trim(),
    subLine: [regionCountLine(g.pool.map((r) => r.loc)), clockSuffix(g.time)].filter(Boolean).join(' '),
    focus: { points: g.pool.map((r) => [r.loc.lat, r.loc.lon]) },
    handoff: { eventType, date },
  };
}

/**
 * The predicate "the served briefing marks this spot a neighbour outlier for this slot". The served
 * mark is AUTHORITATIVE and is tested on its own key, never on the local rating: `briefingScores` (the
 * scores endpoint) and the served briefing can disagree in time (initial load, a failed or lagging scores
 * fetch), and a marked place with no local rating must still not be named.
 *
 * @param {{date: *, eventType: *, outlierKeys: ?Set<string>}} slot the door's slot and marks
 * @returns {function(object): boolean} the predicate over a location
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function isMarkedOutlier(slot) {
  return (loc) => !!slot.outlierKeys?.has(outlierKey(loc.name, slot.date, slot.eventType));
}

/**
 * The highest-rated entry of the pool (the first of equals; an unrated one counts as -1), or null for an
 * empty pool.
 *
 * @param {Array<{loc: object, rating: ?number}>} pool the rated pool
 * @returns {?{loc: object, rating: ?number}} the best entry
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function bestRated(pool) {
  return pool.reduce((b, r) => (b == null || (r.rating ?? -1) > (b.rating ?? -1) ? r : b), null);
}

/**
 * The highest-rated pool entry the served briefing has NOT marked an outlier (the first of equals), or
 * null when every entry is marked or the pool is empty.
 *
 * @param {Array<{loc: object, rating: ?number}>} pool the rated pool
 * @param {function(object): boolean} marked the outlier predicate
 * @returns {?{loc: object, rating: ?number}} the best unmarked entry
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function bestUnmarkedRated(pool, marked) {
  return pool.reduce(
    (b, r) => (marked(r.loc) || (b != null && (r.rating ?? -1) <= (b.rating ?? -1)) ? b : r),
    null,
  );
}

/**
 * Whether a marked outlier was passed over for {@code bestUnmarked}. An unrated marked place counts as
 * skipped (its served rating was at least the guard's minimum, so it would have outranked anything the
 * floor rejects); a rated one only when it ties or beats the best unmarked spot. It looks at every
 * candidate, not just the pool, because a marked place the scores endpoint has not rated may be absent
 * from the pool (rated spots only).
 *
 * @param {Array<object>} candidates every gathered spot
 * @param {function(object): boolean} marked the outlier predicate
 * @param {?{rating: ?number}} bestUnmarked the best unmarked pool entry
 * @param {{date: *, eventType: *, briefingScores: Map}} slot the door window and score source
 * @returns {boolean} true when an outlier was skipped
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function skippedAnOutlier(candidates, marked, bestUnmarked, slot) {
  return candidates.some((l) => {
    if (!marked(l)) return false;
    const rating = ratingFor(l, slot.date, slot.eventType, slot.briefingScores);
    return rating == null || rating >= (bestUnmarked?.rating ?? -1);
  });
}

/**
 * The spot a single-region door may NAME: the best unmarked one, unless an outlier was skipped and that
 * spot is unrated or below {@link NEIGHBOUR_NAMED_FLOOR}, in which case none (the door lands on the
 * region alone). Mirrors `PlanWindowProjector.topSlot` and `windowFirstCards.bestReachOf`.
 *
 * @param {Array<object>} candidates every gathered spot
 * @param {Array<{loc: object, rating: ?number}>} pool the rated pool
 * @param {{date: *, eventType: *, briefingScores: Map, outlierKeys: ?Set<string>}} slot the slot
 * @returns {?{loc: object, rating: ?number}} the pool entry to name, or null
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function topNamedSpot(candidates, pool, slot) {
  const marked = isMarkedOutlier(slot);
  const bestUnmarked = bestUnmarkedRated(pool, marked);
  const skipped = skippedAnOutlier(candidates, marked, bestUnmarked, slot);
  return skipped && (bestUnmarked?.rating == null || bestUnmarked.rating < NEIGHBOUR_NAMED_FLOOR)
    ? null
    : bestUnmarked;
}

/**
 * Single region (a region press, never a bare sunrise or sunset) -> focus it and open the top-rated location,
 * unless it is a neighbour outlier. A top
 * location opens its callout; without one, fall back to fitting the region's pins (not both - they would
 * race the map camera). A single qualifying spot still restricts the map's markers to just it (no points
 * -> the location handoff selects it); non-topic single-region drilldowns don't restrict.
 *
 * @param {object} trigger a `region` or `event` trigger
 * @param {{date: *, eventType: *, briefingScores: Map, outlierKeys: ?Set<string>}} slot the slot
 * @param {string} dl the day label
 * @param {object} g the gathered pool:
 *   `{candidates, pool, titleRegion, filterAction, qualifyingNames, time}`
 * @returns {object} a {@link resolveDoor} result
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function singleRegionDoor(trigger, slot, dl, g) {
  const { date, eventType } = slot;
  const top = topNamedSpot(g.candidates, g.pool, slot);
  const titleRegion = g.titleRegion || (bestRated(g.pool)?.loc.regionName ?? '');
  return {
    title: titleRegion || (top?.loc.name ?? 'On the map'),
    subLine: trigger.label ? labelDayLine(trigger.label, dl) : dayEventLine(dl, eventType, g.time),
    focus: g.qualifyingNames ? { names: g.qualifyingNames } : null,
    handoff: top
      ? { eventType, locationName: top.loc.name, date, filterAction: g.filterAction }
      : { eventType, region: titleRegion, date, filterAction: g.filterAction },
  };
}

/**
 * Region / Event - gather the pins, then decide qualifying-set vs fit-all (an event, or several regions) vs single
 * region.
 *
 * @param {object} trigger a `region` or `event` trigger
 * @param {Array<object>} enabled the enabled, placed locations
 * @param {{date: *, eventType: *, briefingScores: Map, outlierKeys: ?Set<string>}} slot the slot
 * @param {string} dl the day label
 * @returns {object} a {@link resolveDoor} result
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function resolveRegionOrEventDoor(trigger, enabled, slot, dl) {
  const candidates = gatherCandidates(trigger, enabled);
  const qualifying = !!(trigger.locationNames && trigger.locationNames.length);
  const pool = ratedPool(candidates, slot);
  const g = {
    candidates,
    pool,
    titleRegion: trigger.region || null,
    filterAction: trigger.filterAction ?? null,
    qualifyingNames: qualifying ? pool.map((r) => r.loc.name) : null,
    regionsInvolved: new Set(pool.map((r) => r.loc.regionName).filter(Boolean)),
    time: formatClock(pool.length > 0 ? solarTimeFor(pool[0].loc, slot.date, slot.eventType) : null),
  };
  if (qualifying && pool.length > 1) return qualifyingSetDoor(trigger, slot, dl, g);
  // A sunrise or sunset press names no place, so it opens none, however many regions it covers (owner, 2026-12-31).
  const bareEvent = trigger.kind === 'event' && !qualifying;
  if (!g.titleRegion && (bareEvent || g.regionsInvolved.size > 1)) return multiRegionDoor(slot, dl, g);
  return singleRegionDoor(trigger, slot, dl, g);
}

/**
 * Resolves a normalised trigger into what the door needs: a headline (`title`, `subLine`), the
 * window and spot it lands on (`handoff`), and the spot set it narrows to (`focus`). Derived from
 * data already on the client (locations, forecasts, briefing scores); no new data.
 *
 * @param {Object} trigger  normalised trigger ({@link normalizeMapTrigger}):
 *   { kind: 'region'|'event'|'location'|'further-ahead'|'aurora', region?, locationName?, filterAction?,
 *     darkSky?, label?, date, eventType }
 * @param {Object} ctx  { locations, briefingScores, todayStr, outlierKeys? } -
 *   `outlierKeys` ({@link outlierKeysOf}) is absent on a caller with no briefing, which reads as
 *   none marked.
 *
 * <p>⚠️ The single-region branch never NAMES a neighbour outlier, mirroring
 * `PlanWindowProjector.topSlot` (and the client twin `windowFirstCards.bestReachOf`): a marked spot
 * keeps its star but is skipped (the mark alone decides - see the in-body note on why it never depends
 * on the local rating); if one was skipped and the next rated spot is below
 * {@link NEIGHBOUR_NAMED_FLOOR} (or none is rated) NO spot is named and the door lands on the region
 * alone. The mark must come from the served briefing, not `briefingScores`, which carries no flag.
 * @returns {{title: ?string, subLine: ?string, focus: ?{points: number[][], names?: string[]},
 *   handoff: Object}}
 */
export function resolveDoor(trigger, ctx) {
  const {
    locations = [], briefingScores = new Map(), todayStr, outlierKeys = null,
  } = ctx;
  const { date, eventType } = trigger;
  const enabled = locations.filter((l) => l.enabled !== false && l.lat != null && l.lon != null);
  const dl = date ? dayName(date, todayStr).label : '';
  const slot = { date, eventType, briefingScores, outlierKeys };

  const fixed = resolveFixedKindDoor(trigger, date, eventType);
  if (fixed) return fixed;
  if (trigger.kind === 'further-ahead') return resolveFurtherAheadDoor(trigger, enabled, date);
  if (trigger.kind === 'location') return resolveLocationDoor(trigger, enabled, slot, dl);
  return resolveRegionOrEventDoor(trigger, enabled, slot, dl);
}

/**
 * The trigger for a handoff OBJECT, or null when it names no kind and no region (a plain date string or
 * a shape the positional call handles). The `kind` cases come first, because they are the callers that
 * name their own kind; the bare `region` shape is last. Without a kind branch the object would fall past
 * `region` into the positional `event` trigger whose `date` is the whole object.
 *
 * @param {object} h the handoff object (truthy, `typeof 'object'`)
 * @returns {?object} a trigger for {@link resolveDoor}, or null
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function normalizeHandoffObject(h) {
  switch (h.kind) {
    case 'aurora':
      // First, because it is the one caller that names its own kind: a door to a night.
      return { kind: 'aurora', date: h.date };
    case 'astro':
      return { kind: 'astro', date: h.date };
    case 'warning':
      return warningTriggerOf(h);
    case 'further-ahead':
      return furtherAheadTriggerOf(h);
    case 'event':
      return eventTriggerOf(h);
    default:
      return h.region ? regionTriggerOf(h) : null;
  }
}

/** Further ahead's "These N places on the map ›": the warning (and optionally one of its served regions) and its window. */
function warningTriggerOf(h) {
  return {
    kind: 'warning',
    date: h.date,
    eventType: h.eventType,
    warningId: h.warningId,
    regionId: h.regionId ?? null,
  };
}

/** The Coming up chronology's own map channel (D8), the sole producer of a bare `filterAction` handoff. */
function furtherAheadTriggerOf(h) {
  return {
    kind: 'further-ahead',
    filterAction: h.filterAction ?? null,
    darkSky: !!h.darkSky,
    label: h.label ?? null,
    date: h.date,
  };
}

/**
 * The object form of the event door, for the one field the positional `(date, eventType)` call cannot
 * carry: `topicType` (the Coming up weather chip's hot-topic type), ABSENT (not null) when not asked, so
 * the shape is exactly the positional call's. An event door names no place, so it takes no `frame`.
 */
function eventTriggerOf(h) {
  return {
    kind: 'event',
    date: h.date,
    eventType: h.eventType,
    ...(h.topicType ? { topicType: h.topicType } : {}),
  };
}

/**
 * A region trigger, optionally carrying a hot topic's qualifying locations + label so the door narrows
 * to just those pins (elevated inversion spots, coastal tide spots, ...).
 */
function regionTriggerOf(h) {
  return {
    kind: 'region',
    region: h.region,
    date: h.date,
    eventType: h.eventType,
    locationNames: h.locationNames ?? null,
    label: h.label ?? null,
    filterAction: h.filterAction ?? null,
  };
}

/**
 * Turns whatever `onShowOnMap` was called with into a normalised trigger object for
 * {@link resolveDoor}. Extracted from `App.jsx`'s former `handleShowOnMap` (removed in overlay convergence C4;
 * found untested by adversarial review, P3b) so the branch ORDER — the part that actually matters — is a unit,
 * not inline glue nobody can reach with a fixture.
 *
 * <h2>Order is the whole point</h2>
 *
 * <p>Every `else if` here is checked against the shape of `dateOrHandoff`, and it used to matter
 * that the `kind:'further-ahead'` check (D8's map channel) ran BEFORE the generic `filterAction`-bearing
 * check that used to become `kind:'topic'` — both objects carried a `filterAction`, and getting the
 * order wrong would have silently turned a coastal/dark-sky action into a `kind:'topic'` trigger
 * instead. P6 (`docs/engineering/coming-up-plan.md` D7) deleted `kind:'topic'` and its only caller,
 * `HotTopicStrip`, along with it, so that hazard is gone rather than merely ordered around — the
 * history is kept here because the next new trigger kind should reason about ordering the same way.
 *
 * @param {*}        dateOrHandoff either a plain date string, or a handoff object naming its own
 *                                 `kind`/`filterAction`/`region`
 * @param {?string}  eventType    SUNRISE/SUNSET, for the plain-date-string call shapes
 * @param {?string}  locationName a specific location, for the location-drilldown call shape
 * @returns {object} a trigger for {@link resolveDoor}
 */
export function normalizeMapTrigger(dateOrHandoff, eventType, locationName = null) {
  if (dateOrHandoff && typeof dateOrHandoff === 'object') {
    const trigger = normalizeHandoffObject(dateOrHandoff);
    if (trigger) return trigger;
  }
  if (locationName) {
    return { kind: 'location', locationName, date: dateOrHandoff, eventType };
  }
  return { kind: 'event', date: dateOrHandoff, eventType };
}

/**
 * The door's four always-present fields: the window (`date`, `targetType`) and the place it lands on.
 * A REGION door keeps its region even when the resolution found a top spot to open (`handoff` then
 * carries only `locationName`): the Map tab frames the region AND selects the spot, so an away region
 * is not stranded outside scope behind one callout (C4).
 *
 * @param {object} trigger a normalised trigger
 * @param {object} h the resolved `handoff` (empty object when absent)
 * @returns {{date: *, targetType: ?string, region: ?string, locationName: ?string}}
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function doorBase(trigger, h) {
  return {
    date: trigger.date,
    targetType: h.eventType ?? null,
    region: h.region ?? (trigger.kind === 'region' ? trigger.region ?? null : null),
    locationName: h.locationName ?? null,
  };
}

/**
 * The field only the aurora, astro and warning kinds carry: `night` for a night's own address,
 * `warnFilter` for a warning's places. Empty for every other kind.
 *
 * @param {object} trigger a normalised trigger
 * @returns {object} `{night}`, `{warnFilter}` or `{}`
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function doorKindFields(trigger) {
  if (trigger.kind === 'aurora') return { night: { date: trigger.date, layer: 'AURORA' } };
  if (trigger.kind === 'astro') return { night: { date: trigger.date, layer: 'ASTRO' } };
  if (trigger.kind === 'warning') {
    return { warnFilter: { warningId: trigger.warningId, regionId: trigger.regionId ?? null } };
  }
  return {};
}

/**
 * The optional fields read off the resolved handoff: `filterAction`, `topicType`, `darkSky` and `frame`.
 * Each is ABSENT unless it applies. `frame` is the camera of a door that names a place (a Your places
 * chip, This week's best): set by the producer, never inferred from the trigger's kind, and carried only
 * when the door resolved a single place.
 *
 * @param {object} trigger a normalised trigger
 * @param {object} h the resolved `handoff`
 * @param {?string} locationName the door's resolved location name
 * @returns {object} the fields that apply, in `filterAction`, `topicType`, `darkSky`, `frame` order
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function doorHandoffFields(trigger, h, locationName) {
  const fields = {};
  if (h.filterAction) fields.filterAction = h.filterAction;
  // The Coming up weather chip's topic, for the Map to select on arrival (`kind:'event'` only).
  if (trigger.kind === 'event' && trigger.topicType) fields.topicType = trigger.topicType;
  if (h.darkSky) fields.darkSky = true;
  if (trigger.frame && locationName) fields.frame = trigger.frame;
  return fields;
}

/**
 * The spot-set fields: `focusNames` (a TEMPORARY named lens on the tab) and `focusPoints` (to fit),
 * each present only when the resolved focus has a non-empty list.
 *
 * @param {?{names?: string[], points?: number[][]}} focus `resolveDoor`'s focus
 * @returns {object} `{focusNames?, focusPoints?}`
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function doorFocusFields(focus) {
  const fields = {};
  if (focus?.names?.length) fields.focusNames = focus.names;
  if (focus?.points?.length) fields.focusPoints = focus.points;
  return fields;
}

/**
 * The wrapper-supplied lens fields (`WindowFirstShell.openMapTab` -> `openMapDoor` spreads the Plan's
 * rating floor and reach tier, and `inPlace`, onto whatever it is handed, a trigger included). Copied
 * when the trigger carries the key at all (even as null), otherwise ABSENT.
 *
 * @param {object} trigger a normalised trigger
 * @returns {object} the passthrough keys the trigger carries
 *
 * @internal Exported for tests; callers use resolveDoor / doorFromTrigger / normalizeMapTrigger / outlierKeysOf / spotsNamed.
 */
export function doorPassthroughFields(trigger) {
  const fields = {};
  ['minRating', 'limitMinutes', 'inPlace', 'keepWindow'].forEach((key) => {
    if (trigger[key] !== undefined) fields[key] = trigger[key];
  });
  return fields;
}

/**
 * A normalised trigger as the structured door `openMapTabFromPlan` (`hooks/useMapHandoffs.js`) sends. The location,
 * region, event and filter resolution is `resolveDoor`'s own (the top-rated spot of a single
 * region, the exact spot set of a coming-up card), read off its `handoff`/`focus` rather than
 * re-decided here. A night trigger names its night (`night`), a spot-set trigger its names
 * (`focusNames`, a TEMPORARY named lens on the tab) and its points (`focusPoints`, to fit).
 * Fields that do not apply are ABSENT, not null, so a plain door's payload is unchanged. The
 * wrapper-supplied lens fields (`minRating`, `limitMinutes`) and `inPlace` ride through untouched.
 *
 * @param {object} trigger a normalised trigger ({@link normalizeMapTrigger})
 * @param {object} ctx     `resolveDoor`'s context
 * @returns {object} a door for `openMapTabFromPlan`
 */
export function doorFromTrigger(trigger, ctx) {
  const resolved = resolveDoor(trigger, ctx);
  const h = resolved.handoff || {};
  const base = doorBase(trigger, h);
  return {
    ...base,
    ...doorKindFields(trigger),
    ...doorHandoffFields(trigger, h, base.locationName),
    ...doorFocusFields(resolved.focus),
    ...doorPassthroughFields(trigger),
  };
}
