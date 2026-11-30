/**
 * View-model helpers for a warning's "Where, in PhotoCast" section (weather-warnings-plan.md section 16, WW2).
 *
 * <p>Regions, counts and Met Office area names are served facts (the shared, ETag-cached {@code /api/warnings});
 * nothing here counts or re-derives coverage. The one client derivation is {@link includesSegments}: a set
 * intersection of the served {@code locationIds} with the reader's private bookmarks and the place they have open,
 * which can never ride the shared payload (architecture-decisions.md, "Backend-heavy" item 6).
 */

/** How many region rows show before the rest wait behind "+N more regions". */
export const WHERE_VISIBLE_REGIONS = 6;

/** How many places or areas an Includes clause names before it says "and N more". */
export const INCLUDES_NAMED_CAP = 3;

/**
 * The warning's served regions as printed rows, in served order (never re-sorted).
 *
 * @param {?object} warning a served {@code WarningDto}
 * @returns {?Array<{key: string, id: *, name: string, count: ?string}>} null when the payload carries no {@code regions}
 *          (an older payload: no list at all), an empty array when the warning covers no PhotoCast region
 */
export function regionRows(warning) {
  const regions = warning?.regions;
  if (!Array.isArray(regions)) return null;
  return regions
    .filter((r) => r && typeof r.name === 'string' && r.name.trim() !== '')
    .map((r) => ({
      key: String(r.id ?? r.name),
      id: r.id ?? null,
      name: r.name,
      // A count that is not a number is left out rather than printed as "undefined places".
      count: Number.isFinite(r.placeCount) ? `${r.placeCount} ${r.placeCount === 1 ? 'place' : 'places'}` : null,
    }));
}

/**
 * The names of the Met Office's own areas: the served names, else the codes, else nothing.
 *
 * @param {?object} warning a served {@code WarningDto}
 * @returns {string[]}
 */
export function areaNames(warning) {
  const named = Array.isArray(warning?.affectedAreaNames) ? warning.affectedAreaNames.filter(Boolean) : [];
  if (named.length > 0) return named;
  return Array.isArray(warning?.affectedAreas) ? warning.affectedAreas.filter(Boolean) : [];
}

/** The names to print: at most the cap, then "N more" as the last item. */
function nameList(names) {
  const shown = names.slice(0, INCLUDES_NAMED_CAP);
  const more = names.length - shown.length;
  return more > 0 ? [...shown, `${more} more`] : shown;
}

/**
 * What the reader has inside the warning: the place they have open, their bookmarked places and their bookmarked
 * areas, each only where the warning's served {@code locationIds} cover it.
 *
 * <p>Gating decision: no role check and no Pro pill. A Lite reader's favourites status is {@code 'locked'} with empty
 * sets, so the clause is simply absent for them; the open place is for every role. An inline clause is too small to
 * carry a pill (the same call the tide clauses make).
 *
 * @param {object} args
 * @param {object} args.warning a served {@code WarningDto}
 * @param {Array<{id: number, name: string}>} [args.locations] the client roster, which names the places
 * @param {?number} [args.openPlaceId] the place the surface has open, if any
 * @param {?object} [args.favourites] the {@code useFavourites()} value
 * @returns {{open: ?string, places: string[], areas: string[]}}
 */
export function includesParts({
  warning, locations = [], openPlaceId = null, favourites = null,
}) {
  const covered = new Set(Array.isArray(warning?.locationIds) ? warning.locationIds : []);
  const roster = Array.isArray(locations) ? locations : [];
  const nameOf = (id) => roster.find((l) => l?.id === id)?.name ?? null;
  const open = openPlaceId != null && covered.has(openPlaceId) ? nameOf(openPlaceId) : null;
  const ready = favourites?.status === 'ready';
  const stars = ready && favourites.placeIds ? [...favourites.placeIds] : [];
  const places = stars
    .filter((id) => covered.has(id) && !(open != null && id === openPlaceId))
    .map(nameOf)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  const areas = ready && Array.isArray(favourites.bookmarkedAreas)
    ? favourites.bookmarkedAreas
      .filter((a) => a?.name && Array.isArray(a.locationIds) && a.locationIds.some((id) => covered.has(id)))
      .map((a) => a.name)
      .sort((a, b) => a.localeCompare(b))
    : [];
  return { open, places, areas };
}

/**
 * The Includes sentence as segments, so the renderer can set the names in the medium weight:
 * "Includes Tynemouth (open now) and your places Angel of the North, St. Mary's Lighthouse."
 *
 * @param {{open: ?string, places: string[], areas: string[]}} parts from {@link includesParts}
 * @returns {Array<{text: string, strong: boolean}>} empty when nothing matches
 */
export function includesSegments(parts) {
  const clauses = [];
  if (parts.open) {
    clauses.push([{ text: parts.open, strong: true }, { text: ' (open now)', strong: false }]);
  }
  [[parts.places, 'place'], [parts.areas, 'area']].forEach(([names, kind]) => {
    if (names.length === 0) return;
    const listed = nameList(names);
    const clause = [{ text: `your ${kind}${names.length === 1 ? '' : 's'} `, strong: false }];
    listed.forEach((item, index) => {
      const last = index === listed.length - 1;
      const isMore = names.length > INCLUDES_NAMED_CAP && last;
      // Commas inside a clause's list; the "and" is only the capped tail ("A, B, C and 2 more").
      if (index > 0) clause.push({ text: isMore ? ' and ' : ', ', strong: false });
      clause.push({ text: item, strong: !isMore });
    });
    clauses.push(clause);
  });
  if (clauses.length === 0) return [];
  const out = [{ text: 'Includes ', strong: false }];
  clauses.forEach((clause, index) => {
    if (index > 0) out.push({ text: index === clauses.length - 1 ? ' and ' : ', ', strong: false });
    out.push(...clause);
  });
  out.push({ text: '.', strong: false });
  return out;
}

/** The segments as one plain string. */
export function segmentsText(segments) {
  return segments.map((s) => s.text).join('');
}

/**
 * The collapsed Map row's second meta line: the first two region names, then " +N" when there are more.
 *
 * @param {?object} warning a served {@code WarningDto}
 * @returns {?string} null when there is no region to name
 */
export function regionsSummary(warning) {
  const rows = regionRows(warning);
  if (!rows || rows.length === 0) return null;
  const head = rows.slice(0, 2).map((r) => r.name).join(', ');
  return rows.length > 2 ? `${head} +${rows.length - 2}` : head;
}

/**
 * The screen-reader tail on the collapsed Map row, speaking the names the visible second line shows (label in name):
 * ", covers Yorkshire Dales", ", covers A and B", ", covers A, B and 1 more PhotoCast region".
 *
 * @param {?object} warning a served {@code WarningDto}
 * @returns {?string} null when there is no region to name
 */
export function regionsSpoken(warning) {
  const rows = regionRows(warning);
  if (!rows || rows.length === 0) return null;
  if (rows.length <= 2) return `, covers ${rows.slice(0, 2).map((r) => r.name).join(' and ')}`;
  const more = rows.length - 2;
  return `, covers ${rows[0].name}, ${rows[1].name} and ${more} more PhotoCast ${more === 1 ? 'region' : 'regions'}`;
}
