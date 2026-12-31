/**
 * Seasons on the client (docs/engineering/place-highlights-plan.md section 4). The server holds every season as a row
 * and serves its windows with this year's report applied; the client only asks whether a date falls inside one, a
 * licensed derivation (architecture-decisions.md, "Backend-heavy") that the place card, the map chip and the filter
 * share. No season is named here.
 */

/** What marks a season in the map's one set of subject filters, beside the location types. */
const KEY_PREFIX = 'season:';

/** A season's key in the map's subject filter set. */
export const seasonKey = (code) => `${KEY_PREFIX}${code}`;

/** Whether a subject filter key is a season's. */
export const isSeasonKey = (key) => key.startsWith(KEY_PREFIX);

/** Whether an ISO date falls inside one of the season's served windows. */
function isOn(season, date) {
  return (season.windows ?? []).some((window) => window.start <= date && date <= window.end);
}

/**
 * The seasons on at a date, in the served order.
 *
 * @param {Array<object>} seasons the served seasons
 * @param {?Iterable<string>} codes keep only these codes; null keeps every season
 * @param {?string} date an ISO date; no date means nothing is on
 * @returns {Array<object>}
 */
export function seasonsOn(seasons, codes, date) {
  if (!date) return [];
  const wanted = codes == null ? null : new Set(codes);
  return (seasons ?? []).filter((season) => (wanted == null || wanted.has(season.code)) && isOn(season, date));
}

/**
 * The subject filters in force on a date: a season that is not on then filters nothing, but stays chosen for when the
 * reader steps back to a date it is on. Returns the same set when nothing is dropped.
 */
export function filtersInForce(filters, seasonsOnDate) {
  const on = new Set(seasonsOnDate.map((season) => seasonKey(season.code)));
  const kept = [...filters].filter((key) => !isSeasonKey(key) || on.has(key));
  return kept.length === filters.size ? filters : new Set(kept);
}

/** Whether a place is of a chosen type or has a chosen season. */
export function matchesSubject(location, filters) {
  return (location.locationType ?? []).some((type) => filters.has(type))
    || (location.seasons ?? []).some((season) => filters.has(seasonKey(season.code)));
}
